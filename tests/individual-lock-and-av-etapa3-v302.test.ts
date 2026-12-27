import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { globalWindowsOpLock } from '@core/security/windows-op-lock';
import { ServiceManager, type RawServicesPayload } from '@core/services/service-manager';
import { AppsManager } from '@core/windows-mgmt/apps-manager';
import type { DebloatSnapshotService } from '@core/windows-mgmt/debloat-snapshot-service';
import { describeStandaloneWindowsOp } from '@main/windows/active-operations';
import { translateAppError } from '@shared/lib/error-translator';

const PFN = 'Clipchamp.Clipchamp_1.0.0.0_x64__yxz26nhyzhsrt';
const ok = { exitCode: 0, stdout: '', stderr: '' };

function makeApps(exec: () => Promise<typeof ok> = async () => ok) {
  const appx = vi.fn(exec);
  const dism = vi.fn(exec);
  const createSnapshot = vi.fn(() => ({ id: 's1' }));
  const snapshots = new Proxy({}, { get: () => createSnapshot }) as unknown as DebloatSnapshotService;
  const mgr = new AppsManager(undefined, undefined, undefined, undefined, appx, dism, snapshots);
  const actions = {
    appx: () => mgr.removeAppx('Clipchamp.Clipchamp', PFN),
    dism: () => mgr.removeElevatedDebloatItem('optional-feature', 'Recall', 'Recall')
  };
  return { mgr, appx, dism, createSnapshot, actions };
}

afterEach(() => expect(globalWindowsOpLock.getActive()).toBeNull());

describe('v3.0.2 Etapa 3 — trava nas remoções individuais', () => {
  it.each(['appx', 'dism'] as const)('%s: com outra operação ativa, nada é removido nem gravado', async (kind) => {
    const t = makeApps();
    const lock = globalWindowsOpLock.acquire('maintenance:x', 'Manutenção do sistema');
    try {
      await expect(t.actions[kind]()).rejects.toThrow(/WINDOWS_OP_LOCKED.*Manutenção do sistema/);
      expect(t.createSnapshot).not.toHaveBeenCalled();
      expect(t[kind]).not.toHaveBeenCalled();
    } finally {
      lock.release();
    }
    await t.actions[kind]();
    expect(t[kind]).toHaveBeenCalledTimes(1);
  });

  it.each(['appx', 'dism'] as const)('%s: segura a trava durante a remoção, aparece no aviso de saída e a libera', async (kind) => {
    let finish!: () => void;
    const t = makeApps(() => new Promise((r) => (finish = () => r(ok))));
    const running = t.actions[kind]();
    expect(() => globalWindowsOpLock.acquire('maintenance:y', 'Manutenção')).toThrow(/WINDOWS_OP_LOCKED/);
    await expect(t.actions[kind]()).rejects.toThrow(/WINDOWS_OP_LOCKED/);
    expect(describeStandaloneWindowsOp(globalWindowsOpLock)).toMatch(/Remoção/);
    finish();
    await running;
    expect(t[kind]).toHaveBeenCalledTimes(1);
  });

  it.each(['appx', 'dism'] as const)('%s: libera a trava em código de falha, exceção e snapshot recusado', async (kind) => {
    await expect(makeApps(async () => ({ ...ok, exitCode: 1 })).actions[kind]()).rejects.toThrow();
    expect(globalWindowsOpLock.getActive()).toBeNull();
    await expect(makeApps(async () => { throw new Error('spawn'); }).actions[kind]()).rejects.toThrow('spawn');
    expect(globalWindowsOpLock.getActive()).toBeNull();
    const t = makeApps();
    t.createSnapshot.mockImplementation(() => { throw new Error('disco cheio'); });
    await expect(t.actions[kind]()).rejects.toThrow();
    expect(t[kind]).not.toHaveBeenCalled();
  });

  it('o lote remove todos os itens sem bloquear a si mesmo', async () => {
    const t = makeApps();
    const state = await new Promise<{ items: Array<{ status: string }> }>((resolve) => {
      t.mgr.startDebloatBatch(
        [
          { name: 'Clipchamp.Clipchamp', packageFullName: PFN, displayName: 'Clipchamp' },
          { name: 'Microsoft.BingNews', packageFullName: 'Microsoft.BingNews_1.0.0.0_x64__8wekyb3d8bbwe', displayName: 'Notícias' }
        ],
        resolve
      );
    });
    expect(state.items.map((i) => i.status)).toEqual(['removed', 'removed']);
    expect(t.appx).toHaveBeenCalledTimes(2);
  });

  it('verificações e limpeza de componentes entram no aviso de saída; filas já registradas não se repetem', () => {
    for (const [owner, expected] of [['tools:sfc-verify', 'X'], ['deep-clean-dism', 'X'], ['maintenance:1', null]] as const) {
      const lock = globalWindowsOpLock.acquire(owner, 'X');
      expect(describeStandaloneWindowsOp(globalWindowsOpLock)).toBe(expected);
      lock.release();
    }
    expect(describeStandaloneWindowsOp(globalWindowsOpLock)).toBeNull();
    expect(readFileSync('src/main/main.ts', 'utf8')).toContain('describeStandaloneWindowsOp(globalWindowsOpLock)');
  });

  it('a tela diz qual operação está em andamento', () => {
    const t = translateAppError(
      new Error('WINDOWS_OP_LOCKED: Já existe uma operação do Windows em andamento (Cancelamento do timeout).')
    );
    expect(t.code).toBe('WINDOWS_OP_LOCKED');
    expect(t.message).toContain('Cancelamento do timeout');
    for (const f of ['src/renderer/pages/AppsPage.tsx', 'src/renderer/components/DebloatInventoryView.tsx']) {
      expect(readFileSync(f, 'utf8')).toContain('WINDOWS_OP_LOCKED');
    }
  });
});

const spooler = {
  name: 'Spooler', displayName: 'Spooler', state: 'Running', startMode: 'Auto' as const,
  pathName: 'C:\\Windows\\System32\\spoolsv.exe', description: null, dependencies: []
};
const healthy: RawServicesPayload = { services: [spooler], servicesStatus: 'ok', antivirusProducts: [], antivirusStatus: 'ok' };

describe('v3.0.2 Etapa 3 — proteção do antivírus nunca libera sem confirmar', () => {
  function makeServices(payload: RawServicesPayload) {
    const exec = vi.fn(async () => ({ exitCode: 0, stdout: '    ESTADO : 1  STOPPED', stderr: '' }));
    return { exec, mgr: new ServiceManager(undefined, async () => payload, exec) };
  }

  it.each<[string, RawServicesPayload, RegExp]>([
    ['lista vazia', { ...healthy, services: [] }, /lista atual/],
    ['serviço ausente', { ...healthy, services: [{ ...spooler, name: 'Outro' }] }, /lista atual/],
    ['falha ao ler serviços', { ...healthy, servicesStatus: 'failed' }, /lista de serviços/],
    ['falha ao ler antivírus', { ...healthy, antivirusStatus: 'failed' }, /antivírus/],
    ['Windows sem Central de Segurança', { ...healthy, antivirusStatus: 'unavailable' }, /Central de Segurança/],
    ['resposta sem estado', { services: [spooler], antivirusProducts: [] }, /lista de serviços/]
  ])('%s: recusa parar, reiniciar e mudar o modo, mas permite iniciar', async (_label, payload, reason) => {
    const { mgr, exec } = makeServices(payload);
    for (const action of ['stop', 'restart', 'set-manual', 'set-auto', 'set-auto-delayed', 'set-disabled'] as const) {
      const err = await mgr.control('Spooler', action).catch((e: Error) => e);
      expect(err).toBeInstanceOf(Error);
      expect((err as Error).message).toMatch(/^SERVICE_PROTECTION_UNVERIFIED/);
      const shown = translateAppError(err);
      expect(shown.code).toBe('SERVICE_PROTECTION_UNVERIFIED');
      expect(shown.message).toMatch(reason);
    }
    expect(exec).not.toHaveBeenCalled();
    await expect(mgr.control('Spooler', 'start')).resolves.toMatchObject({ ok: true });
  });

  it('nenhum antivírus registrado, com leitura bem-sucedida, permite a ação', async () => {
    const { mgr, exec } = makeServices(healthy);
    await expect(mgr.control('spooler', 'stop')).resolves.toMatchObject({ ok: true });
    // Parada + consulta que confirma STOPPED
    expect(exec.mock.calls.map((c) => (c as unknown as [string, string[]])[1][0])).toEqual(['stop', 'query']);
  });

  it('a listagem continua sem o antivírus, mas não mostra lista vazia quando a leitura falhou', async () => {
    await expect(makeServices({ ...healthy, antivirusStatus: 'failed' }).mgr.list()).resolves.toHaveLength(1);
    await expect(makeServices({ ...healthy, services: [], servicesStatus: 'failed' }).mgr.list()).rejects.toThrow(/serviços/);
  });
});

describe.skipIf(process.platform !== 'win32')('v3.0.2 Etapa 3 — services-list.ps1 informa o estado de cada leitura', () => {
  const script = readFileSync('scripts/powershell/services-list.ps1', 'utf8');
  // Substitui os cmdlets por falsos: nenhum dado real do computador é lido
  async function run(av: string, svc: string): Promise<RawServicesPayload> {
    const fake = `function Get-Service { }
function Get-CimInstance { param($Namespace, $ClassName, $OperationTimeoutSec, $ErrorAction)
  if ($ClassName -eq 'AntiVirusProduct') { ${av} } else { ${svc} } }
`;
    const encoded = Buffer.from(fake + script, 'utf16le').toString('base64');
    const { stdout } = await promisify(execFile)('powershell', ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded]);
    return JSON.parse(stdout) as RawServicesPayload;
  }
  const missing = "CimCmdlets\\Get-CimInstance -Namespace 'root/CoreShiftInexistente' -ClassName X -ErrorAction Stop";
  const oneSvc = "[pscustomobject]@{ Name='Svc'; DisplayName='Svc'; State='Running'; StartMode='Auto' }";

  it.each([
    ['tudo certo, sem antivírus', '', oneSvc, 'ok', 'ok'],
    ['falha no antivírus', "throw 'WMI'", oneSvc, 'ok', 'failed'],
    ['sem SecurityCenter2', missing, oneSvc, 'ok', 'unavailable'],
    ['falha nos serviços', '', "throw 'WMI'", 'failed', 'ok']
  ])('%s', async (_label, av, svc, services, antivirus) => {
    const out = await run(av, svc);
    expect(out.servicesStatus).toBe(services);
    expect(out.antivirusStatus).toBe(antivirus);
    expect(out.services).toHaveLength(services === 'ok' ? 1 : 0);
  });
});
