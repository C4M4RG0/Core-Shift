import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { CoreDatabase } from '@core/storage/database';
import {
  ESSENTIAL_APPS_CATALOG,
  EXCLUDED_AUTOUNATTEND_APPS,
  WINGET_OFFICIAL_URL
} from '@core/windows-mgmt/essentials-catalog';
import { EssentialsInstallerService } from '@core/windows-mgmt/essentials-installer';
import {
  extractWinGetProgressPct,
  parseWinGetListOutput,
  type WinGetAdapter,
  type WinGetAvailability,
  type WinGetInstallCheck,
  type WinGetInstallExecResult,
  type WinGetPackageAvailability
} from '@core/windows-mgmt/winget-adapter';
import { essentialsStartArgsSchema } from '@shared/schemas/ipc';
import { isAllowedExternalUrl } from '@main/security/policy';

class MockWinGetAdapter implements WinGetAdapter {
  available = true;
  version: string | null = 'v1.29.380';
  installed = new Set<string>();
  inconclusiveInstallCheck = new Set<string>();
  unavailablePackages = new Set<string>();
  installCalls: string[] = [];
  installHandler?: (
    wingetId: string,
    onProgress?: (pct: number | null) => void
  ) => Promise<WinGetInstallExecResult>;
  findInInstalledInventory?: (patterns: readonly RegExp[]) => Promise<WinGetInstallCheck>;

  async checkAvailability(): Promise<WinGetAvailability> {
    if (!this.available) {
      return { available: false, version: null, error: 'WinGet ausente' };
    }
    return { available: true, version: this.version };
  }

  async isPackageInstalled(wingetId: string): Promise<WinGetInstallCheck> {
    if (this.inconclusiveInstallCheck.has(wingetId)) {
      return { state: 'inconclusive', version: null, detail: 'Leitura ambígua' };
    }
    if (this.installed.has(wingetId)) {
      return { state: 'installed', version: '1.0.0' };
    }
    return { state: 'not-installed', version: null };
  }

  async checkPackageAvailable(wingetId: string): Promise<WinGetPackageAvailability> {
    if (this.unavailablePackages.has(wingetId)) {
      return { state: 'unavailable', version: null, detail: 'Pacote ausente' };
    }
    return { state: 'available', version: '2.0.0' };
  }

  async installPackage(
    wingetId: string,
    _source: 'winget' | 'msstore',
    onProgress?: (pct: number | null) => void
  ): Promise<WinGetInstallExecResult> {
    this.installCalls.push(wingetId);
    if (this.installHandler) {
      return this.installHandler(wingetId, onProgress);
    }
    onProgress?.(50);
    onProgress?.(100);
    this.installed.add(wingetId);
    return { exitCode: 0, stdout: 'Instalado com êxito', stderr: '' };
  }
}

describe('Instalar aplicativos essenciais via WinGet', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  function createDb(): CoreDatabase {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'coreshift-ess-test-'));
    tempDirs.push(dir);
    return new CoreDatabase(path.join(dir, 'test.sqlite'));
  }

  it('mantém catálogo fechado com os 16 essenciais autorizados e exclui WinRAR, Google Chrome, VLC, Office e WhatsApp', () => {
    expect(ESSENTIAL_APPS_CATALOG.map((i) => ({ id: i.id, wingetId: i.wingetId, source: i.source }))).toEqual([
      { id: 'steam', wingetId: 'Valve.Steam', source: 'winget' },
      { id: 'discord', wingetId: 'Discord.Discord', source: 'winget' },
      { id: 'lightshot', wingetId: 'Skillbrains.Lightshot', source: 'winget' },
      { id: '7zip', wingetId: '7zip.7zip', source: 'winget' },
      { id: 'cpuz', wingetId: 'CPUID.CPU-Z', source: 'winget' },
      { id: 'hydra', wingetId: 'HydraLauncher.Hydra', source: 'winget' },
      { id: 'radmin-vpn', wingetId: 'Famatech.RadminVPN', source: 'winget' },
      { id: 'vscode', wingetId: 'Microsoft.VisualStudioCode', source: 'winget' },
      { id: 'git', wingetId: 'Git.Git', source: 'winget' },
      { id: 'riot-games', wingetId: 'RiotGames.Valorant.BR', source: 'winget' },
      { id: 'java', wingetId: 'Oracle.JavaRuntimeEnvironment', source: 'winget' },
      { id: 'chatgpt', wingetId: 'OpenAI.ChatGPT', source: 'winget' },
      { id: 'claude', wingetId: 'Anthropic.Claude', source: 'winget' },
      { id: 'opera-gx', wingetId: 'Opera.OperaGX', source: 'winget' },
      { id: 'spotify', wingetId: 'Spotify.Spotify', source: 'winget' },
      { id: 'adobe-reader', wingetId: 'Adobe.Acrobat.Reader.64-bit', source: 'winget' }
    ]);

    const adobe = ESSENTIAL_APPS_CATALOG.find((i) => i.id === 'adobe-reader');
    expect(adobe?.postInstallDelayMs).toBeGreaterThanOrEqual(10000);

    expect(EXCLUDED_AUTOUNATTEND_APPS).toEqual(['WinRAR', 'Google Chrome', 'VLC']);
    for (const excluded of ['winrar', 'chrome', 'google-chrome', 'vlc', 'office-365', 'whatsapp', '9NKSQGP7F2NH', 'Microsoft.Office', 'RARLab.WinRAR', 'Google.Chrome', 'VideoLAN.VLC']) {
      expect(ESSENTIAL_APPS_CATALOG.some((i) => i.id === excluded || i.wingetId === excluded)).toBe(false);
      expect(essentialsStartArgsSchema.safeParse({ ids: [excluded], confirmed: true }).success).toBe(false);
    }
  });

  it('trata ausência do WinGet orientando para o canal oficial e bloqueando início da fila', async () => {
    const db = createDb();
    const adapter = new MockWinGetAdapter();
    adapter.available = false;
    const svc = new EssentialsInstallerService(db, undefined, adapter);

    const rep = await svc.getCatalogStatus();
    expect(rep.wingetAvailable).toBe(false);
    expect(rep.wingetInstallUrl).toBe(WINGET_OFFICIAL_URL);
    expect(isAllowedExternalUrl(rep.wingetInstallUrl)).toBe(true);
    expect(rep.items.every((i) => i.status === 'unavailable')).toBe(true);

    await expect(svc.startQueue(['steam'], true)).rejects.toThrow(/WINGET_UNAVAILABLE/);
    db.close();
  });

  it('rejeita ID fora do catálogo, falta de confirmação e fila simultânea duplicada', async () => {
    const db = createDb();
    const adapter = new MockWinGetAdapter();
    let releaseInstall!: () => void;
    const blockPromise = new Promise<void>((r) => {
      releaseInstall = r;
    });
    adapter.installHandler = async (wingetId) => {
      await blockPromise;
      adapter.installed.add(wingetId);
      return { exitCode: 0, stdout: 'ok', stderr: '' };
    };

    const svc = new EssentialsInstallerService(db, undefined, adapter);

    await expect(svc.startQueue(['steam'], false)).rejects.toThrow(/CONFIRMATION_REQUIRED/);
    await expect(svc.startQueue(['winrar'], true)).rejects.toThrow(/CATALOG_ID_NOT_ALLOWED/);
    await expect(svc.startQueue(['Google.Chrome'], true)).rejects.toThrow(/CATALOG_ID_NOT_ALLOWED/);
    await expect(svc.startQueue(['vlc'], true)).rejects.toThrow(/CATALOG_ID_NOT_ALLOWED/);

    await svc.startQueue(['steam'], true);
    await expect(svc.startQueue(['discord'], true)).rejects.toThrow(/QUEUE_ALREADY_RUNNING/);

    releaseInstall();
    await svc.waitForIdle();
    db.close();
  });

  it('detecta pacote já instalado na pré-verificação sem reinstalar e registra no histórico', async () => {
    const db = createDb();
    const adapter = new MockWinGetAdapter();
    adapter.installed.add('7zip.7zip');
    const svc = new EssentialsInstallerService(db, undefined, adapter);

    await svc.startQueue(['7zip'], true);
    await svc.waitForIdle();

    const state = svc.getQueueState();
    expect(state.running).toBe(false);
    expect(state.items[0]?.status).toBe('already-installed');
    expect(adapter.installCalls).toEqual([]);

    const ops = db.listOperations(10);
    expect(ops).toHaveLength(1);
    expect(ops[0]?.summary).toContain('7zip.7zip');
    db.close();
  });

  it('prossegue para o próximo item após falha e registra ambos os resultados no histórico', async () => {
    const db = createDb();
    const adapter = new MockWinGetAdapter();
    adapter.installHandler = async (wingetId, onProgress) => {
      if (wingetId === 'Valve.Steam') {
        return { exitCode: 1603, stdout: '', stderr: 'Erro fatal do instalador' };
      }
      onProgress?.(80);
      adapter.installed.add(wingetId);
      return { exitCode: 0, stdout: 'Sucesso', stderr: '' };
    };

    const svc = new EssentialsInstallerService(db, undefined, adapter);
    await svc.startQueue(['steam', '7zip'], true);
    await svc.waitForIdle();

    const state = svc.getQueueState();
    expect(state.items[0]?.status).toBe('failed');
    expect(state.items[0]?.message).toContain('1603');
    expect(state.items[1]?.status).toBe('installed');

    const ops = db.listOperations(10);
    expect(ops).toHaveLength(2);
    db.close();
  });

  it('interrompe após o aplicativo atual deixando os demais como Não iniciado', async () => {
    const db = createDb();
    const adapter = new MockWinGetAdapter();
    let releaseFirst!: () => void;
    const waitFirst = new Promise<void>((r) => {
      releaseFirst = r;
    });

    adapter.installHandler = async (wingetId) => {
      if (wingetId === 'Valve.Steam') {
        await waitFirst;
      }
      adapter.installed.add(wingetId);
      return { exitCode: 0, stdout: 'ok', stderr: '' };
    };

    const svc = new EssentialsInstallerService(db, undefined, adapter);
    await svc.startQueue(['steam', 'discord', '7zip'], true);
    svc.requestStopAfterCurrent();
    releaseFirst();
    await svc.waitForIdle();

    const state = svc.getQueueState();
    expect(state.items[0]?.status).toBe('installed');
    expect(state.items[1]?.status).toBe('not-started');
    expect(state.items[2]?.status).toBe('not-started');
    expect(adapter.installCalls).toEqual(['Valve.Steam']);
    db.close();
  });

  it('classifica como Resultado inconclusivo quando WinGet retorna 0 mas pós-verificação não confirma', async () => {
    const db = createDb();
    const adapter = new MockWinGetAdapter();
    adapter.installHandler = async () => ({ exitCode: 0, stdout: 'Concluído', stderr: '' });
    // Não adiciona a adapter.installed => pós-verificação retorna not-installed

    const svc = new EssentialsInstallerService(db, undefined, adapter);
    await svc.startQueue(['lightshot'], true);
    await svc.waitForIdle();

    const state = svc.getQueueState();
    expect(state.items[0]?.status).toBe('inconclusive');
    db.close();
  });

  it('extrai porcentagem real apenas quando presente na saída do WinGet', () => {
    expect(extractWinGetProgressPct('Baixando... 42%')).toBe(42);
    expect(extractWinGetProgressPct('10% ... 100%')).toBe(100);
    expect(extractWinGetProgressPct('Verificando hash do instalador...')).toBeNull();
  });

  it('reconhece ID completo ou truncado com reticências na saída do winget list e usa fallback local quando necessário', async () => {
    const truncatedOut =
      '   - \r   \\ \rNome                        ID                       Versão Origem\r\n' +
      '---------------------------------------------------------------------\r\n' +
      'Microsoft Visual Studio Code Microsoft.VisualStudioCo… 1.149.0 winget\r\n';
    expect(parseWinGetListOutput(truncatedOut, '', 0, 'Microsoft.VisualStudioCode')).toEqual({
      state: 'installed',
      version: '1.149.0'
    });

    // Simula winget list retornando inconclusive, mas inventário local (Registro Uninstall) confirmando a instalação
    const db = createDb();
    const adapter = new MockWinGetAdapter();
    let installedInRegistry = false;
    adapter.inconclusiveInstallCheck.add('Valve.Steam');
    adapter.installHandler = async () => {
      installedInRegistry = true;
      return { exitCode: 0, stdout: 'Instalado', stderr: '' };
    };
    adapter.findInInstalledInventory = async () =>
      installedInRegistry
        ? { state: 'installed', version: '2.10.91.91' }
        : { state: 'not-installed', version: null };

    const svc = new EssentialsInstallerService(db, undefined, adapter);
    await svc.startQueue(['steam'], true);
    await svc.waitForIdle();
    expect(svc.getQueueState().items[0]?.status).toBe('installed');
    db.close();
  });
});
