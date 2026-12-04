import { execFile, spawn } from 'node:child_process';
import { join } from 'node:path';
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

export interface WinGetAdapter {
  checkAvailability(): Promise<WinGetAvailability>;
  isPackageInstalled(wingetId: string): Promise<WinGetInstallCheck>;
  checkPackageAvailable(wingetId: string, source: EssentialPackageSource): Promise<WinGetPackageAvailability>;
  installPackage(
    wingetId: string,
    source: EssentialPackageSource,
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

export function extractWinGetProgressPct(chunk: string): number | null {
  // Aceita apenas percentuais explícitos (ex.: "45%") emitidos pelo WinGet
  const matches = Array.from(chunk.matchAll(/\b(100|[1-9]?\d)%(?!\d)/g));
  if (matches.length === 0) return null;
  const last = Number(matches[matches.length - 1]![1]);
  return Number.isFinite(last) && last >= 0 && last <= 100 ? last : null;
}

/**
 * Adaptador real do WinGet para o processo principal.
 * Executa sempre sem shell (`execFile`/`spawn` com vetor de argumentos) e
 * preserva o fluxo oficial de termos, elevação e verificação de hash do WinGet.
 */
export class SystemWinGetAdapter implements WinGetAdapter {
  async checkAvailability(): Promise<WinGetAvailability> {
    const res = await execWinGet(['--version'], 10000);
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
    const res = await execWinGet(['list', '--id', wingetId, '--exact', '--disable-interactivity'], 25000);
    const combined = `${res.stdout}\n${res.stderr}`;

    // Verifica linha tabular contendo o ID exato
    const escaped = wingetId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const idLineRx = new RegExp(`^.*\\b${escaped}\\b.*$`, 'im');
    const matchedLine = combined.match(idLineRx)?.[0];

    if (res.exitCode === 0 && matchedLine) {
      const verMatch = matchedLine.match(new RegExp(`${escaped}\\s+([0-9][0-9A-Za-z._-]*)`, 'i'));
      return {
        state: 'installed',
        version: verMatch?.[1] ?? null
      };
    }

    // Mensagens padrão de "nenhum pacote instalado encontrado" (pt-BR / en-US)
    if (
      /nenhum pacote instalado|no installed package found|no package found/i.test(combined) ||
      res.exitCode === -1978335212 /* APPINSTALLER_CLI_ERROR_NO_APPLICATIONS_FOUND */
    ) {
      return { state: 'not-installed', version: null };
    }

    if (res.exitCode === 0 && !matchedLine) {
      return { state: 'not-installed', version: null };
    }

    return {
      state: 'inconclusive',
      version: null,
      detail: `Não foi possível confirmar se ${wingetId} já está instalado (código ${res.exitCode}).`
    };
  }

  async checkPackageAvailable(
    wingetId: string,
    source: EssentialPackageSource
  ): Promise<WinGetPackageAvailability> {
    const res = await execWinGet(
      ['show', '--id', wingetId, '--exact', '--source', source, '--disable-interactivity'],
      25000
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
    onProgress?: (pct: number | null) => void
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

    return new Promise((resolve) => {
      const child = spawn(exe, args, {
        windowsHide: false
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
}
