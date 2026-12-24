import type { CleanupFileSample } from './management';

/**
 * Tipos da guia Manutenção do sistema (módulo Ferramentas).
 */

export type MaintenanceOpId =
  | 'dism-restore'
  | 'sfc-scan'
  | 'chkdsk-scan'
  | 'chkdsk-fix'
  | 'flush-dns'
  | 'clean-temp';

export type MaintenanceOpStatus =
  | 'queued'
  | 'running'
  | 'success'
  | 'failed'
  | 'skipped'
  | 'not-needed'
  | 'inconclusive'
  | 'scheduled-reboot'
  | 'reboot-required'
  | 'awaiting-decision'
  | 'not-started';

export type TempScopeId = 'user-temp' | 'windows-temp';

export interface TempScopePreview {
  scope: TempScopeId;
  label: string;
  path: string;
  drive?: string | null;
  isSecondaryInternalDrive?: boolean;
  requiresAdmin: boolean;
  accessible: boolean;
  fileCount: number;
  estimatedBytes: number;
  sampleFiles?: CleanupFileSample[];
  error: string | null;
}

export interface MaintenanceEnvironmentInfo {
  checkedAt: number;
  systemDrive: string | null;
  systemDriveValid: boolean;
  systemDriveFileSystem: string | null;
  systemDriveBusType?: string | null;
  systemVolumeId?: string | null;
  systemDriveBlockReason?: string | null;
  userIsAdmin: boolean;
  tempScanId?: string;
  tempScopes: TempScopePreview[];
}

export interface MaintenanceRunRequest {
  operations: MaintenanceOpId[];
  createRestorePoint: boolean;
  tempScopes: TempScopeId[];
  /** Identificador do plano imutável de prévia de temporários confirmado pelo usuário (obrigatório quando clean-temp está incluído). */
  tempPlanId?: string;
  /** Identificador opaco do volume do Windows obtido na revisão (nunca letra ou caminho). */
  expectedSystemVolumeId?: string;
  confirmed: true;
  /** Confirmação específica exigida quando clean-temp está incluído. */
  confirmTempCleanup?: boolean;
  /** Confirmação específica exigida quando chkdsk-fix está incluído. */
  confirmChkdskFix?: boolean;
  /** Se o ponto de restauração falhar, o usuário pode confirmar explicitamente prosseguir sem ele. */
  continueIfRestorePointFails?: boolean;
}

export type RestorePointStatus =
  | 'not-requested'
  | 'creating'
  | 'created'
  | 'recent-exists'
  | 'unavailable'
  | 'failed';

export interface RestorePointResult {
  status: RestorePointStatus;
  message: string;
}

export type MaintenanceTerminationReason =
  | 'completed'
  | 'native-exit-code'
  | 'timeout'
  | 'requested-termination'
  | 'output-limit-exceeded'
  | 'spawn-error';

export interface MaintenanceOpResult {
  id: MaintenanceOpId;
  title: string;
  status: MaintenanceOpStatus;
  progressPct: number | null;
  startedAt: number | null;
  finishedAt: number | null;
  durationMs: number | null;
  /** Tempo decorrido atualizado em fluxo enquanto a operação está em execução. */
  elapsedMs?: number | null;
  /** True quando a operação longa passou do tempo esperado e segue em execução ("Demorando mais que o normal"). */
  slowRunning?: boolean;
  /** Motivo técnico separado de encerramento do processo. */
  terminationReason?: MaintenanceTerminationReason | null;
  exitCode: number | null;
  summary: string | null;
  outputExcerpt: string | null;
  error: string | null;
  /** Aviso exibido quando a operação concluiu mas falhou ao gravar o resultado final no histórico. */
  historyWarning?: string | null;
  /** True quando chkdsk /f encerrou sem comprovar agendamento no BootExecute. */
  scheduleUnconfirmed?: boolean;
  /** Comando sugerido para o usuário copiar e executar manualmente em um terminal elevado (o app nunca executa). */
  manualCommand?: string | null;
  /** Preenchido apenas para clean-temp (separando estimativa da remoção efetiva). */
  cleanupMetrics?: {
    estimatedBytes: number;
    removedBytes: number;
    removedFiles: number;
    skippedFiles: number;
  } | null;
}

export interface MaintenanceQueueState {
  runId: string | null;
  running: boolean;
  stopAfterCurrent: boolean;
  startedAt: number | null;
  finishedAt: number | null;
  restorePoint: RestorePointResult;
  items: MaintenanceOpResult[];
}

export interface MaintenanceRunHistoryRecord {
  id: string;
  runId: string;
  opId: string;
  title: string;
  command: string;
  targetDrive: string | null;
  volumeIdShort: string | null;
  isAdmin: boolean;
  status: string;
  exitCode: number | null;
  terminationReason: string | null;
  durationMs: number | null;
  summary: string | null;
  error: string | null;
  startedAt: number;
  finishedAt: number | null;
}
