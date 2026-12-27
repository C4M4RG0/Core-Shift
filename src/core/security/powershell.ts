import { createHash } from 'node:crypto';
import type { ChildProcess } from 'node:child_process';
import { ExecError, runBinary, spawnBinary, type AllowedBinary, type ExecOptions, type ExecResult } from './exec';

import hardwareInfoScript from '@scripts/powershell/hardware-info.ps1?raw';
import perfSamplerScript from '@scripts/powershell/perf-sampler.ps1?raw';
import memoryDetailsScript from '@scripts/powershell/memory-details.ps1?raw';
import reliabilityEventsScript from '@scripts/powershell/reliability-events.ps1?raw';
import updatesDriversScript from '@scripts/powershell/updates-drivers.ps1?raw';
import batterySleepScript from '@scripts/powershell/battery-sleep.ps1?raw';
import protectionsCheckScript from '@scripts/powershell/protections-check.ps1?raw';
import processesListScript from '@scripts/powershell/processes-list.ps1?raw';
import servicesListScript from '@scripts/powershell/services-list.ps1?raw';
import startupListScript from '@scripts/powershell/startup-list.ps1?raw';
import appsListScript from '@scripts/powershell/apps-list.ps1?raw';
import gamesDetectScript from '@scripts/powershell/games-detect.ps1?raw';
import networkInfoScript from '@scripts/powershell/network-info.ps1?raw';
import gpuSoftwareDetectScript from '@scripts/powershell/gpu-software-detect.ps1?raw';
import verifySignatureScript from '@scripts/powershell/verify-signature.ps1?raw';
import pnpDevicesScript from '@scripts/powershell/pnp-devices.ps1?raw';
import wuaDriverSearchScript from '@scripts/powershell/wua-driver-search.ps1?raw';
import debloatInventoryScript from '@scripts/powershell/debloat-inventory.ps1?raw';
import windowsVolumeInfoScript from '@scripts/powershell/windows-volume-info.ps1?raw';
import driveVolumeInfoScript from '@scripts/powershell/drive-volume-info.ps1?raw';
import registryProbeScript from '@scripts/powershell/registry-probe.ps1?raw';
import currentUserSidScript from '@scripts/powershell/current-user-sid.ps1?raw';

/**
 * Registro fechado de scripts PowerShell.
 *
 * - Os scripts ficam em `scripts/powershell` e são embutidos no bundle do processo
 *   principal no momento da compilação (dentro do app.asar, protegido pelo fuse de
 *   integridade do ASAR). Nenhum script é lido do disco ou baixado em tempo de execução.
 * - O renderer nunca envia código: apenas o processo principal escolhe um ID desta lista.
 * - Os parâmetros são enviados como JSON pela entrada padrão e convertidos em
 *   parâmetros nomeados (splatting) — nunca concatenados ao código.
 * - Os scripts desta versão são somente leitura (verificado por teste automatizado).
 */
export const POWERSHELL_SCRIPTS = {
  'hardware-info': hardwareInfoScript,
  'perf-sampler': perfSamplerScript,
  'memory-details': memoryDetailsScript,
  'reliability-events': reliabilityEventsScript,
  'updates-drivers': updatesDriversScript,
  'battery-sleep': batterySleepScript,
  'protections-check': protectionsCheckScript,
  'processes-list': processesListScript,
  'services-list': servicesListScript,
  'startup-list': startupListScript,
  'apps-list': appsListScript,
  'games-detect': gamesDetectScript,
  'network-info': networkInfoScript,
  'gpu-software-detect': gpuSoftwareDetectScript,
  'verify-signature': verifySignatureScript,
  'pnp-devices': pnpDevicesScript,
  'wua-driver-search': wuaDriverSearchScript,
  'debloat-inventory': debloatInventoryScript,
  'windows-volume-info': windowsVolumeInfoScript,
  'drive-volume-info': driveVolumeInfoScript,
  'registry-probe': registryProbeScript,
  'current-user-sid': currentUserSidScript
} as const;

export type ScriptId = keyof typeof POWERSHELL_SCRIPTS;
export type ScriptParams = Record<string, string | number | boolean>;

/** Inicializador sem aspas duplas, para não depender das regras de citação da linha de comando. */
const BOOTSTRAP = [
  "$ErrorActionPreference='Stop'",
  "$ProgressPreference='SilentlyContinue'",
  '[Console]::OutputEncoding=New-Object System.Text.UTF8Encoding $false',
  '$r=[Console]::In',
  '$p=$r.ReadLine()',
  '$s=$r.ReadToEnd()',
  '$h=@{}',
  'if($p){($p|ConvertFrom-Json).PSObject.Properties|ForEach-Object{$h[$_.Name]=$_.Value}}',
  '& ([scriptblock]::Create($s)) @h'
].join(';');

const BASE_ARGS = ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', BOOTSTRAP];

/**
 * Valida e serializa parâmetros como JSON de uma linha, somente ASCII.
 * O PowerShell lê a entrada padrão na página de código OEM; sem o escape `\uXXXX`,
 * acentos e aspas curvas em caminhos chegariam corrompidos ao script.
 */
export function serializeScriptParams(params: ScriptParams): string {
  for (const [k, v] of Object.entries(params)) {
    if (!/^[A-Za-z][A-Za-z0-9]{0,40}$/.test(k)) throw new ExecError('INVALID_PARAM', `Parâmetro inválido: ${k}`);
    if (typeof v === 'string' && v.length > 4096) throw new ExecError('INVALID_PARAM', `Parâmetro muito longo: ${k}`);
    if (!['string', 'number', 'boolean'].includes(typeof v)) throw new ExecError('INVALID_PARAM', `Tipo inválido: ${k}`);
    if (typeof v === 'number' && !Number.isFinite(v)) throw new ExecError('INVALID_PARAM', `Número inválido: ${k}`);
  }
  return JSON.stringify(params).replace(/[\u007f-\uffff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
}

function getScript(id: ScriptId): string {
  const src = POWERSHELL_SCRIPTS[id];
  if (typeof src !== 'string') throw new ExecError('SCRIPT_NOT_ALLOWED', `Script não registrado: ${String(id)}`);
  return src;
}

/** Executa um script registrado e interpreta a saída como JSON. */
export async function runScriptJson<T>(
  id: ScriptId,
  params: ScriptParams = {},
  timeoutMs = 30000,
  runner: (bin: AllowedBinary, args: readonly string[], options?: ExecOptions) => Promise<ExecResult> = runBinary
): Promise<T> {
  const payload = serializeScriptParams(params) + '\n' + getScript(id);
  const res = await runner('powershell', BASE_ARGS, { input: payload, timeoutMs, maxBufferBytes: 16 * 1024 * 1024 });
  if (res.exitCode !== 0) {
    throw new ExecError('SCRIPT_FAILED', `Script ${id} terminou com código ${res.exitCode}`, {
      stdout: res.stdout.slice(0, 2000),
      stderr: res.stderr.slice(0, 2000),
      exitCode: res.exitCode
    });
  }
  const text = res.stdout.trim();
  const start = text.indexOf('{');
  if (start < 0) throw new ExecError('SCRIPT_BAD_OUTPUT', `Saída inválida do script ${id}`, { stderr: res.stderr.slice(0, 2000) });
  try {
    return JSON.parse(text.slice(start)) as T;
  } catch {
    throw new ExecError('SCRIPT_BAD_OUTPUT', `JSON inválido do script ${id}`);
  }
}

/** Inicia um script persistente; o chamador consome stdout linha a linha. */
export function spawnScript(id: ScriptId, params: ScriptParams = {}): ChildProcess {
  const payload = serializeScriptParams(params) + '\n' + getScript(id);
  const child = spawnBinary('powershell', BASE_ARGS);
  child.stdin?.end(payload, 'utf8');
  return child;
}

/** Hashes SHA-256 dos scripts embutidos (exibidos no diagnóstico e documentação). */
export function scriptManifest(): Array<{ id: ScriptId; sha256: string; bytes: number }> {
  return (Object.keys(POWERSHELL_SCRIPTS) as ScriptId[]).map((id) => {
    const src = POWERSHELL_SCRIPTS[id];
    return { id, sha256: createHash('sha256').update(src, 'utf8').digest('hex'), bytes: Buffer.byteLength(src) };
  });
}
