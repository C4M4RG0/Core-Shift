/**
 * Tipos da v0.5.0: Rede e Internet, Ferramentas do Sistema e Benchmarks.
 */

// ==================== REDE E INTERNET ====================

export interface NetworkAdapterInfo {
  name: string;
  description: string;
  status: string;
  macAddress: string | null;
  linkSpeed: string | null;
  ipv4: string[];
  ipv6: string[];
  gateways: string[];
  dnsServers: string[];
  dhcpEnabled: boolean | null;
}

export interface NetworkInfoReport {
  collectedAt: number;
  hostname: string;
  adapters: NetworkAdapterInfo[];
  isPartial?: boolean;
  partialReason?: string | null;
}

export interface PingTestResult {
  target: string;
  count: number;
  sent: number;
  received: number;
  lost: number;
  lossPct: number;
  minMs: number | null;
  maxMs: number | null;
  avgMs: number | null;
  jitterMs: number | null;
  samplesMs: number[];
  rawOutput: string;
  testedAt: number;
}

export interface DnsFlushResult {
  ok: boolean;
  message: string;
  executedAt: number;
}

// ==================== FERRAMENTAS ====================

export const ALLOWED_TOOL_URIS = [
  'ms-settings:network-status',
  'ms-settings:windowsupdate',
  'ms-settings:storagesense',
  'ms-settings:display',
  'ms-settings:powersleep',
  'ms-settings:appsfeatures',
  'ms-settings:startupapps',
  'ms-settings:privacy',
  'windowsdefender:'
] as const;

export type AllowedToolUri = (typeof ALLOWED_TOOL_URIS)[number];

export interface TrimStatusReport {
  checkedAt: number;
  ntfsTrimEnabled: boolean | null;
  refsTrimEnabled: boolean | null;
  rawOutput: string;
}

export type IntegrityCheckKind = 'sfc-verify' | 'dism-check' | 'dism-scan';

/** `healthy` exige código 0 e confirmação reconhecida no texto; na dúvida, `inconclusive`. */
export type IntegrityCheckStatus =
  | 'healthy'
  | 'issues-found'
  | 'unrepairable'
  | 'reboot-required'
  | 'requires-admin'
  | 'failed'
  | 'inconclusive';

export interface IntegrityCheckResult {
  kind: IntegrityCheckKind;
  status: IntegrityCheckStatus;
  /** Recomenda o reparo pela aba Manutenção (a verificação nunca o inicia). */
  recommendMaintenance: boolean;
  exitCode: number;
  summary: string;
  output: string;
  durationMs: number;
  checkedAt: number;
}

// ==================== BENCHMARKS ====================

export type BenchmarkKind = 'cpu' | 'memory' | 'storage' | 'all';

export interface CpuBenchmarkMetrics {
  singleThreadOpsPerSec: number;
  singleThreadMs: number;
  multiThreadOpsPerSec: number;
  multiThreadMs: number;
  threadsUsed: number;
}

export interface MemoryBenchmarkMetrics {
  bufferSizeMB: number;
  writeMBps: number;
  readMBps: number;
  copyMBps: number;
  durationMs: number;
}

export interface StorageBenchmarkMetrics {
  fileSizeMB: number;
  seqWriteMBps: number;
  seqReadMBps: number;
  durationMs: number;
  directory: string;
}

export interface BenchmarkRunRecord {
  id: string;
  createdAt: number;
  kind: BenchmarkKind;
  label: string;
  cpuModel: string | null;
  cpu: CpuBenchmarkMetrics | null;
  memory: MemoryBenchmarkMetrics | null;
  storage: StorageBenchmarkMetrics | null;
  totalDurationMs: number;
}
