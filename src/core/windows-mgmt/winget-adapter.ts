import { execFile, spawn } from 'node:child_process';
import { join } from 'node:path';
import { runScriptJson } from '@core/security/powershell';
import { isWinGetNoApplicationsFound } from '@core/security/windows-exit-codes';
import type { EssentialPackageSource } from '@shared/types/essentials';

export interface WinGetAvailability {
  available: boolean;
  version: string | null;
  error?: string;
}

export interface WinGetInstallCheck {
  state: 'installed' | 'not-installed' | 'inconclusive';
  version: string | null;
  detail?: string;
}

export interface WinGetPackageAvailability {
  state: 'available' | 'unavailable' | 'inconclusive';
  version: string | null;
  detail?: string;
}

export interface WinGetInstallExecResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}

export interface WinGetUpgradeRawEntry {
  name: string;
  wingetId: string;
  installedVersion: string;
  availableVersion: string;
  source: string | null;
  idTruncated: boolean;
  pinned: boolean;
}

export interface WinGetUpgradesListResult {
  status: 'ok' | 'none' | 'inconclusive';
  items: WinGetUpgradeRawEntry[];
  message?: string;
}

export interface WinGetAdapter {
  checkAvailability(): Promise<WinGetAvailability>;
  isPackageInstalled(wingetId: string): Promise<WinGetInstallCheck>;
  checkPackageAvailable(wingetId: string, source: EssentialPackageSource): Promise<WinGetPackageAvailability>;
  installPackage(
    wingetId: string,
    source: EssentialPackageSource,
    onProgress?: (pct: number | null) => void,
    options?: { acceptSourceAgreements?: boolean }
  ): Promise<WinGetInstallExecResult>;
  findInInstalledInventory?(patterns: readonly RegExp[]): Promise<WinGetInstallCheck>;
  listUpgrades?(): Promise<WinGetUpgradesListResult>;
  upgradePackage?(
    wingetId: string,
    source: string | null,
    onProgress?: (pct: number | null) => void
  ): Promise<WinGetInstallExecResult>;
}

let cachedWinGetExe: string | null = null;

function getWinGetCandidates(): string[] {
  if (process.platform !== 'win32') return [];
  const candidates: string[] = [];
  if (cachedWinGetExe) candidates.push(cachedWinGetExe);
  if (process.env.LOCALAPPDATA) {
    const aliasPath = join(process.env.LOCALAPPDATA, 'Microsoft', 'WindowsApps', 'winget.exe');
    if (!candidates.includes(aliasPath)) candidates.push(aliasPath);
  }
  if (!candidates.includes('winget.exe')) {
    candidates.push('winget.exe');
  }
  return candidates;
}

function execSingleWinGet(
  exe: string,
  args: readonly string[],
  timeoutMs: number
): Promise<WinGetInstallExecResult & { enoent?: boolean }> {
  return new Promise((resolve) => {
    execFile(
      exe,
      args,
      {
        windowsHide: true,
        timeout: timeoutMs,
        maxBuffer: 8 * 1024 * 1024,
        encoding: 'utf8'
      },
      (err, stdout, stderr) => {
        const out = String(stdout ?? '');
        const errText = String(stderr ?? '');
        if (!err) {
          cachedWinGetExe = exe;
          resolve({ exitCode: 0, stdout: out, stderr: errText });
          return;
        }
        const errCode = (err as { code?: unknown }).code;
        if (errCode === 'ENOENT') {
          resolve({ exitCode: -1, stdout: out, stderr: errText || err.message, enoent: true });
          return;
        }
        // O executável foi encontrado e executado (mesmo que o comando tenha retornado código != 0)
        cachedWinGetExe = exe;
        const code = typeof errCode === 'number' ? errCode : 1;
        resolve({
          exitCode: code,
          stdout: out,
          stderr: errText || err.message
        });
      }
    );
  });
}

async function execWinGet(args: readonly string[], timeoutMs = 25000): Promise<WinGetInstallExecResult> {
  const candidates = getWinGetCandidates();
  if (candidates.length === 0) {
    return {
      exitCode: -1,
      stdout: '',
      stderr: 'WinGet disponível apenas no Windows.'
    };
  }

  let lastRes: WinGetInstallExecResult = {
    exitCode: -1,
    stdout: '',
    stderr: 'WinGet não encontrado neste computador.'
  };

  for (const exe of candidates) {
    const res = await execSingleWinGet(exe, args, timeoutMs);
    if (!res.enoent) {
      return { exitCode: res.exitCode, stdout: res.stdout, stderr: res.stderr };
    }
    lastRes = { exitCode: res.exitCode, stdout: res.stdout, stderr: res.stderr };
  }

  return lastRes;
}

export function parseWinGetUpgradeOutput(
  stdout: string,
  stderr: string,
  exitCode: number
): WinGetUpgradesListResult {
  const stripAnsi = (s: string) => s.replace(/\x1B\[[0-9;]*[A-Za-z]/g, '');
  const cleanLines = stripAnsi(`${stdout}\n${stderr}`)
    .split(/\r?\n/)
    .map((line) => {
      const parts = line.split('\r');
      return (parts[parts.length - 1] ?? '').trimEnd();
    });

  const combined = cleanLines.join('\n');
  if (
    /nenhum pacote instalado encontrado|nenhuma atualiza[çc][ãa]o|no installed package found|no applicable upgrade found|no available upgrade found/i.test(
      combined
    )
  ) {
    return { status: 'none', items: [] };
  }

  // Localiza linha de cabeçalho (pt-BR: Nome/ID/Versão/Disponível/Origem | en-US: Name/Id/Version/Available/Source)
  let headerIdx = -1;
  for (let i = 0; i < cleanLines.length; i++) {
    const line = cleanLines[i]!;
    if (
      /\b(Nome|Name)\b/i.test(line) &&
      /\bID\b/i.test(line) &&
      /\b(Vers[aã]o|Version)\b/i.test(line) &&
      /\b(Dispon[ií]vel|Available)\b/i.test(line)
    ) {
      headerIdx = i;
      break;
    }
  }

  if (headerIdx === -1) {
    if (exitCode === 0) {
      return { status: 'none', items: [] };
    }
    return {
      status: 'inconclusive',
      items: [],
      message: `Não foi possível interpretar a listagem do WinGet (código ${exitCode}).`
    };
  }

  let header = cleanLines[headerIdx]!;
  let idCol = header.search(/\bID\b/i);
  let verCol = header.search(/\b(Vers[aã]o|Version)\b/i);
  let availCol = header.search(/\b(Dispon[ií]vel|Available)\b/i);
  let sourceCol = header.search(/\b(Origem|Source)\b/i);

  const items: WinGetUpgradeRawEntry[] = [];
  let inPinnedSection = false;

  for (let i = headerIdx + 1; i < cleanLines.length; i++) {
    const line = cleanLines[i]!;
    const trimmed = line.trim();
    if (!trimmed || /^-+$/.test(trimmed)) continue;

    // Cabeçalho repetido (ex.: tabela da seção de pacotes fixados/pinned)
    if (
      /\b(Nome|Name)\b/i.test(line) &&
      /\bID\b/i.test(line) &&
      /\b(Vers[aã]o|Version)\b/i.test(line) &&
      /\b(Dispon[ií]vel|Available)\b/i.test(line)
    ) {
      header = line;
      idCol = header.search(/\bID\b/i);
      verCol = header.search(/\b(Vers[aã]o|Version)\b/i);
      availCol = header.search(/\b(Dispon[ií]vel|Available)\b/i);
      sourceCol = header.search(/\b(Origem|Source)\b/i);
      continue;
    }

    // Linhas de resumo ou cabeçalho de seção de pacotes fixados (pinned)
    if (/^\d+\s+(atualiza|upgrade)/i.test(trimmed)) continue;
    if (
      /following packages|seguintes pacotes|require explicit targeting|exigem direcionamento expl[ií]cito|n[ãa]o podem ser atualizados|pinned/i.test(
        trimmed
      ) &&
      trimmed.split(/\s{2,}/).length < 4
    ) {
      inPinnedSection = true;
      continue;
    }

    // Extrai colunas usando posições do cabeçalho com fallback por múltiplos espaços
    let name = '';
    let wingetId = '';
    let installedVersion = '';
    let availableVersion = '';
    let source: string | null = null;

    if (idCol > 0 && verCol > idCol && availCol > verCol && line.length >= availCol) {
      name = line.slice(0, idCol).trim();
      wingetId = line.slice(idCol, verCol).trim();
      installedVersion = line.slice(verCol, availCol).trim();
      if (sourceCol > availCol) {
        availableVersion = line.slice(availCol, sourceCol).trim();
        source = line.slice(sourceCol).trim() || null;
      } else {
        const rest = line.slice(availCol).trim().split(/\s+/);
        availableVersion = rest[0] ?? '';
        source = rest[1] ?? null;
      }
    } else {
      const cols = trimmed.split(/\s{2,}/);
      if (cols.length >= 4) {
        name = cols[0] ?? '';
        wingetId = cols[1] ?? '';
        installedVersion = cols[2] ?? '';
        availableVersion = cols[3] ?? '';
        source = cols[4] ?? null;
      }
    }

    if (!wingetId || !availableVersion || /\s/.test(wingetId)) continue;

    const idTruncated = wingetId.includes('…') || wingetId.endsWith('...');
    items.push({
      name: name || wingetId,
      wingetId,
      installedVersion: installedVersion || 'Desconhecida',
      availableVersion,
      source: source || null,
      idTruncated,
      pinned: inPinnedSection
    });
  }

  if (items.length === 0) {
    return exitCode === 0
      ? { status: 'none', items: [] }
      : {
          status: 'inconclusive',
          items: [],
          message: `Nenhum item válido identificado na saída do WinGet (código ${exitCode}).`
        };
  }

  return { status: 'ok', items };
}

export function extractWinGetProgressPct(chunk: string): number | null {
  // Aceita apenas percentuais explícitos (ex.: "45%") emitidos pelo WinGet
  const matches = Array.from(chunk.matchAll(/\b(100|[1-9]?\d)%(?!\d)/g));
  if (matches.length === 0) return null;
  const last = Number(matches[matches.length - 1]![1]);
  return Number.isFinite(last) && last >= 0 && last <= 100 ? last : null;
}

export function parseWinGetListOutput(
  stdout: string,
  stderr: string,
  exitCode: number,
  wingetId: string
): WinGetInstallCheck {
  // Remove códigos ANSI e fragmentos de spinner separados por \r
  const stripAnsi = (s: string) => s.replace(/\x1B\[[0-9;]*[A-Za-z]/g, '');
  const combined = stripAnsi(`${stdout}\n${stderr}`)
    .split(/\r?\n/)
    .map((line) => {
      const parts = line.split('\r');
      return parts[parts.length - 1] ?? '';
    })
    .join('\n');

  const escaped = wingetId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const idLineRx = new RegExp(`^.*\\b${escaped}\\b.*$`, 'im');
  let matchedLine = combined.match(idLineRx)?.[0];

  // Suporta IDs longos truncados pelo WinGet com reticências ("Microsoft.VisualStudioCo…")
  if (!matchedLine && wingetId.length >= 12) {
    const prefix = wingetId.slice(0, 12).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const truncRx = new RegExp(`^.*${prefix}[^\\s]*….*$`, 'im');
    matchedLine = combined.match(truncRx)?.[0];
  }

  if (exitCode === 0 && matchedLine) {
    const verMatch =
      matchedLine.match(new RegExp(`${escaped}\\s+([0-9][0-9A-Za-z._-]*)`, 'i')) ??
      matchedLine.match(/…\s+([0-9][0-9A-Za-z._-]*)/);
    return {
      state: 'installed',
      version: verMatch?.[1] ?? null
    };
  }

  if (
    /nenhum pacote instalado|no installed package found|no package found/i.test(combined) ||
    isWinGetNoApplicationsFound(exitCode)
  ) {
    return { state: 'not-installed', version: null };
  }

  if (exitCode === 0 && !matchedLine) {
    return { state: 'not-installed', version: null };
  }

  return {
    state: 'inconclusive',
    version: null,
    detail: `Não foi possível confirmar se ${wingetId} já está instalado (código ${exitCode}).`
  };
}

/**
 * Adaptador real do WinGet para o processo principal.
 * Executa sempre sem shell (`execFile`/`spawn` com vetor de argumentos) e
 * preserva o fluxo oficial de termos, elevação e verificação de hash do WinGet.
 */
export class SystemWinGetAdapter implements WinGetAdapter {
  async checkAvailability(): Promise<WinGetAvailability> {
    const res = await execWinGet(['--version'], 15000);
    if (res.exitCode !== 0) {
      return {
        available: false,
        version: null,
        error: res.stderr.trim() || `WinGet retornou código ${res.exitCode}.`
      };
    }
    const ver = res.stdout.trim().split(/\r?\n/)[0]?.trim() ?? null;
    return { available: true, version: ver };
  }

  async isPackageInstalled(wingetId: string): Promise<WinGetInstallCheck> {
    const res = await execWinGet(
      ['list', '--id', wingetId, '--exact', '--accept-source-agreements', '--disable-interactivity'],
      60000
    );
    return parseWinGetListOutput(res.stdout, res.stderr, res.exitCode, wingetId);
  }

  async findInInstalledInventory(patterns: readonly RegExp[]): Promise<WinGetInstallCheck> {
    try {
      const raw = await runScriptJson<{
        apps: Array<{ name: string; displayName: string; version: string | null }>;
      }>('apps-list', {}, 25000);
      for (const app of raw.apps ?? []) {
        const label = `${app.displayName ?? ''} ${app.name ?? ''}`.trim();
        if (patterns.some((rx) => rx.test(app.displayName ?? '') || rx.test(app.name ?? '') || rx.test(label))) {
          return { state: 'installed', version: app.version ?? null };
        }
      }
      return { state: 'not-installed', version: null };
    } catch {
      return { state: 'inconclusive', version: null };
    }
  }

  async checkPackageAvailable(
    wingetId: string,
    source: EssentialPackageSource
  ): Promise<WinGetPackageAvailability> {
    const res = await execWinGet(
      [
        'show',
        '--id',
        wingetId,
        '--exact',
        '--source',
        source,
        '--accept-source-agreements',
        '--disable-interactivity'
      ],
      60000
    );
    const combined = `${res.stdout}\n${res.stderr}`;

    if (res.exitCode === 0 && combined.toLowerCase().includes(wingetId.toLowerCase())) {
      const verMatch = combined.match(/(?:Vers[aã]o|Version):\s*([^\r\n]+)/i);
      return {
        state: 'available',
        version: verMatch?.[1]?.trim() ?? null
      };
    }

    if (/nenhum pacote encontrado|no package found|package not found/i.test(combined)) {
      return {
        state: 'unavailable',
        version: null,
        detail: `Pacote ${wingetId} não encontrado na fonte oficial "${source}".`
      };
    }

    return {
      state: 'inconclusive',
      version: null,
      detail: `Não foi possível verificar a disponibilidade de ${wingetId} (código ${res.exitCode}).`
    };
  }

  async installPackage(
    wingetId: string,
    source: EssentialPackageSource,
    onProgress?: (pct: number | null) => void,
    options?: { acceptSourceAgreements?: boolean }
  ): Promise<WinGetInstallExecResult> {
    if (!cachedWinGetExe) {
      await this.checkAvailability();
    }
    const exe = cachedWinGetExe ?? getWinGetCandidates()[0] ?? null;
    if (!exe) {
      return { exitCode: -1, stdout: '', stderr: 'WinGet não encontrado neste computador.' };
    }

    // Respeita o fluxo oficial do WinGet e do Windows (sem --ignore-security-hash, sem --force, sem shell)
    const args = ['install', '--id', wingetId, '--exact', '--source', source];
    if (options?.acceptSourceAgreements) {
      args.push('--accept-source-agreements', '--accept-package-agreements');
    }

    return new Promise((resolve) => {
      const child = spawn(exe, args, {
        windowsHide: false,
        stdio: ['ignore', 'pipe', 'pipe']
      });

      let stdout = '';
      let stderr = '';

      child.stdout?.on('data', (chunk: Buffer) => {
        const text = chunk.toString('utf8');
        stdout += text;
        if (stdout.length > 256 * 1024) stdout = stdout.slice(-256 * 1024);
        const pct = extractWinGetProgressPct(text);
        if (pct !== null) onProgress?.(pct);
      });

      child.stderr?.on('data', (chunk: Buffer) => {
        const text = chunk.toString('utf8');
        stderr += text;
        if (stderr.length > 128 * 1024) stderr = stderr.slice(-128 * 1024);
      });

      child.on('error', (err) => {
        resolve({ exitCode: -1, stdout, stderr: err.message });
      });

      child.on('close', (code) => {
        resolve({ exitCode: code ?? 1, stdout, stderr });
      });
    });
  }

  async listUpgrades(): Promise<WinGetUpgradesListResult> {
    const res = await execWinGet(
      ['upgrade', '--include-unknown', '--accept-source-agreements', '--disable-interactivity'],
      60000
    );
    return parseWinGetUpgradeOutput(res.stdout, res.stderr, res.exitCode);
  }

  async upgradePackage(
    wingetId: string,
    source: string | null,
    onProgress?: (pct: number | null) => void
  ): Promise<WinGetInstallExecResult> {
    if (!cachedWinGetExe) {
      await this.checkAvailability();
    }
    const exe = cachedWinGetExe ?? getWinGetCandidates()[0] ?? null;
    if (!exe) {
      return { exitCode: -1, stdout: '', stderr: 'WinGet não encontrado neste computador.' };
    }

    const args = ['upgrade', '--id', wingetId, '--exact'];
    if (source && /^[a-z0-9._-]+$/i.test(source)) {
      args.push('--source', source);
    }

    return new Promise((resolve) => {
      const child = spawn(exe, args, { windowsHide: false });
      let stdout = '';
      let stderr = '';

      child.stdout?.on('data', (chunk: Buffer) => {
        const text = chunk.toString('utf8');
        stdout += text;
        if (stdout.length > 256 * 1024) stdout = stdout.slice(-256 * 1024);
        const pct = extractWinGetProgressPct(text);
        if (pct !== null) onProgress?.(pct);
      });

      child.stderr?.on('data', (chunk: Buffer) => {
        const text = chunk.toString('utf8');
        stderr += text;
        if (stderr.length > 128 * 1024) stderr = stderr.slice(-128 * 1024);
      });

      child.on('error', (err) => {
        resolve({ exitCode: -1, stdout, stderr: err.message });
      });

      child.on('close', (code) => {
        resolve({ exitCode: code ?? 1, stdout, stderr });
      });
    });
  }
}
