import crypto from 'node:crypto';
import type { HardwareCollector } from '@core/hardware/collector';
import type { NetworkService } from '@core/network/network-service';
import { sanitizeConsoleOutput } from '@core/security/console-encoding';
import { isElevationRequiredError } from '@core/security/elevation-error';
import { globalWindowsOpLock } from '@core/security/windows-op-lock';
import { interpretSfcResult } from '@core/security/windows-exit-codes';
import {
  ExecError,
  runBinary,
  runLongBinary,
  type AllowedBinary,
  type ExecResult,
  type LongAllowedBinary,
  type LongExecProgress,
  type LongExecResult
} from '@core/security/exec';
import type { CoreDatabase } from '@core/storage/database';
import type { AppLogger } from '@core/storage/logger';
import type { CleanupManager } from '@core/windows-mgmt/cleanup-manager';
import type { CleanupExecutionPlanPreview } from '@shared/types/management';
import type {
  MaintenanceEnvironmentInfo,
  MaintenanceOpId,
  MaintenanceOpResult,
  MaintenanceQueueState,
  MaintenanceRunHistoryRecord,
  MaintenanceRunRequest,
  RestorePointResult,
  TempScopeId,
  TempScopePreview
} from '@shared/types/maintenance';

import {
  fetchWindowsVolumeInfo,
  hasChkdskBootScheduleChange,
  interpretChkdskResult,
  normalizeDriveLetter,
  readBootExecuteEntries,
  validateWindowsVolumeTarget,
  type RawWindowsVolumeInfo,
  type ValidatedWindowsVolume
} from './chkdsk-volume';

const OP_TITLES: Record<MaintenanceOpId, string> = {
  'dism-restore': 'Reparar imagem do Windows (DISM /RestoreHealth)',
  'sfc-scan': 'Reparar arquivos do sistema (sfc /scannow)',
  'chkdsk-scan': 'Verificar integridade do disco (chkdsk /scan)',
  'chkdsk-fix': 'Reparar erros do disco (chkdsk /f)',
  'flush-dns': 'Limpar cache DNS (ipconfig /flushdns)',
  'clean-temp': 'Limpar arquivos temporários'
};

/** Ordem canônica segura: DISM sempre antes do SFC. */
const CANONICAL_ORDER: readonly MaintenanceOpId[] = [
  'dism-restore',
  'sfc-scan',
  'chkdsk-scan',
  'chkdsk-fix',
  'flush-dns',
  'clean-temp'
];

export interface MaintenanceLongCommandHooks {
  onProgress?: (progress: LongExecProgress) => void;
  onSlow?: (elapsedMs: number) => void;
}

export interface MaintenanceExecutor {
  runCommand(binary: AllowedBinary, args: readonly string[], timeoutMs?: number): Promise<ExecResult>;
  /** Execução longa em fluxo (DISM, SFC, CHKDSK) sem encerramento automático por timeout. */
  runLongCommand?(
    binary: LongAllowedBinary,
    args: readonly string[],
    hooks?: MaintenanceLongCommandHooks
  ): Promise<LongExecResult>;
  /** Consulta somente leitura da unidade e volume do Windows via Win32_OperatingSystem. */
  getWindowsVolumeInfo?(): Promise<RawWindowsVolumeInfo>;
  /** Leitura somente leitura de HKLM\...\Session Manager\BootExecute. */
  readBootExecute?(): Promise<string[] | null>;
  createRestorePoint(): Promise<RestorePointResult>;
}

export function createDefaultMaintenanceExecutor(): MaintenanceExecutor {
  return {
    runCommand(binary, args, timeoutMs = 120000) {
      return runBinary(binary, args, { timeoutMs, encoding: binary === 'powershell' ? 'utf8' : 'oem' });
    },
    runLongCommand(binary, args, hooks) {
      return runLongBinary(binary, args, {
        encoding: 'oem',
        expectedDurationMs: 120_000,
        maxOutputBytes: 64 * 1024,
        onProgress: hooks?.onProgress,
        onSlow: hooks?.onSlow
      });
    },
    getWindowsVolumeInfo() {
      return fetchWindowsVolumeInfo();
    },
    readBootExecute() {
      return readBootExecuteEntries();
    },
    async createRestorePoint(): Promise<RestorePointResult> {
      const res = await runBinary(
        'powershell',
        [
          '-NoLogo',
          '-NoProfile',
          '-NonInteractive',
          '-Command',
          "[Console]::OutputEncoding = [Text.Encoding]::UTF8; try { Checkpoint-Computer -Description 'CoreShift Manutencao' -RestorePointType 'MODIFY_SETTINGS' -ErrorAction Stop; Write-Output 'CORESHIFT_RP:CREATED' } catch { $hr = $_.Exception.HResult; $id = $_.FullyQualifiedErrorId; if ($id -match 'Frequency' -or $hr -eq -2147023838) { Write-Output 'CORESHIFT_RP:RECENT_EXISTS'; exit 2 } elseif ($_.Exception -is [System.UnauthorizedAccessException] -or $id -match 'Disabled|AccessDenied') { Write-Output 'CORESHIFT_RP:UNAVAILABLE'; exit 3 } else { Write-Error $_.Exception.Message; exit 1 } }"
        ],
        { timeoutMs: 60000, encoding: 'utf8' }
      );
      const text = sanitizeOutput(`${res.stdout}\n${res.stderr}`);
      if (res.exitCode === 0 && /CORESHIFT_RP:CREATED/i.test(text)) {
        return {
          status: 'created',
          message: 'Ponto de restauração criado com sucesso. (Nota: pontos de restauração não recuperam arquivos temporários excluídos.)'
        };
      }
      if (res.exitCode === 2 || /CORESHIFT_RP:RECENT_EXISTS/i.test(text)) {
        return {
          status: 'recent-exists',
          message: 'Já existe um ponto de restauração recente criado nas últimas 24 horas pelo Windows.'
        };
      }
      if (res.exitCode === 3 || /CORESHIFT_RP:UNAVAILABLE/i.test(text)) {
        return {
          status: 'unavailable',
          message:
            'A Proteção do Sistema está desativada ou exige execução como Administrador. Nenhum ponto foi criado.'
        };
      }
      return {
        status: 'failed',
        message: `Não foi possível criar o ponto de restauração: ${sanitizeConsoleOutput(text, 220) || `código ${res.exitCode}`}`
      };
    }
  };
}

export function detectWindowsSystemDrive(): { drive: string | null; valid: boolean } {
  const normalized = normalizeDriveLetter(process.env.SystemDrive);
  return { drive: normalized, valid: normalized !== null };
}

const SYSTEM_ALTERING_OPS = new Set<MaintenanceOpId>([
  'dism-restore',
  'sfc-scan',
  'chkdsk-fix',
  'clean-temp'
]);

const OP_COMMAND_LABELS: Record<MaintenanceOpId, string> = {
  'dism-restore': 'DISM /Online /Cleanup-Image /RestoreHealth',
  'sfc-scan': 'sfc /scannow',
  'chkdsk-scan': 'chkdsk <unidade> /scan',
  'chkdsk-fix': 'chkdsk <unidade> /f',
  'flush-dns': 'ipconfig /flushdns',
  'clean-temp': 'CleanupManager (%TEMP% / %SystemRoot%\\Temp)'
};

function shortenVolumeId(volumeId: string | null | undefined): string | null {
  if (!volumeId) return null;
  const match = volumeId.match(/\{([0-9a-fA-F]{8})/);
  if (match?.[1]) return `vol-${match[1].toLowerCase()}`;
  const clean = volumeId.replace(/[^A-Za-z0-9]/g, '');
  return clean ? `vol-${clean.slice(0, 8).toLowerCase()}` : null;
}

export function sanitizeOutput(raw: string): string {
  return sanitizeConsoleOutput(raw, 12000)
    .replace(/[A-Za-z]:\\Users\\[^\\\s]+/gi, 'C:\\Users\\[USUARIO]')
    .replace(/\\\\\?\\Volume\{[0-9a-fA-F-]+\}\\?/gi, 'vol-[REDACTED]')
    .replace(/\b(Serial(?:Number)?\s*[:=]\s*)[^\s,;]+/gi, '$1[REDACTED]');
}

export class SystemMaintenanceService {
  private queue: MaintenanceQueueState = {
    runId: null,
    running: false,
    stopAfterCurrent: false,
    startedAt: null,
    finishedAt: null,
    restorePoint: { status: 'not-requested', message: '' },
    items: []
  };
  private activeRunPromise: Promise<void> | null = null;
  private lastTempPreview = new Map<TempScopeId, TempScopePreview>();
  private lastTempScanId: string | null = null;
  private lastReviewedVolumeId: string | null = null;

  constructor(
    private readonly hardware: Pick<HardwareCollector, 'getSystemInfo'>,
    private readonly network: Pick<NetworkService, 'flushDns'>,
    private readonly cleanup: Pick<CleanupManager, 'scan' | 'preparePlan' | 'executePlan' | 'getPlanPreview'>,
    private readonly db: CoreDatabase,
    private readonly executor: MaintenanceExecutor = createDefaultMaintenanceExecutor(),
    private readonly logger?: AppLogger,
    private readonly onQueueChanged?: (state: MaintenanceQueueState) => void
  ) {
    // Reconcilia operações deixadas em 'started' por encerramento abrupto do app -> 'unknown-result' (nunca reexecuta)
    try {
      const reconciled = this.db.reconcileInterruptedMaintenanceRuns();
      if (reconciled > 0) {
        this.logger?.warn(
          'maintenance',
          `${reconciled} operação(ões) de manutenção interrompida(s) marcada(s) como "Resultado desconhecido".`
        );
      }
    } catch {
      // banco indisponível na inicialização
    }
  }

  getQueueState(): MaintenanceQueueState {
    return {
      ...this.queue,
      restorePoint: { ...this.queue.restorePoint },
      items: this.queue.items.map((i) => ({ ...i }))
    };
  }

  async waitForIdle(): Promise<void> {
    if (this.activeRunPromise) {
      await this.activeRunPromise;
    }
  }

  private async resolveWindowsVolume(): Promise<ValidatedWindowsVolume> {
    const envDrive = process.env.SystemDrive;
    if (this.executor.getWindowsVolumeInfo) {
      try {
        const raw = await this.executor.getWindowsVolumeInfo();
        return validateWindowsVolumeTarget(envDrive, raw);
      } catch {
        return validateWindowsVolumeTarget(envDrive, null);
      }
    }
    // Fallback somente para mocks de testes unitários que não implementam getWindowsVolumeInfo
    const norm = normalizeDriveLetter(envDrive);
    if (!norm) return validateWindowsVolumeTarget(envDrive, null);
    const sysInfo = await this.hardware.getSystemInfo(false);
    const vol = sysInfo.volumes.find(
      (v) => v.letter.toUpperCase() === norm || `${v.letter.toUpperCase()}:` === norm
    );
    return validateWindowsVolumeTarget(envDrive, {
      osSystemDrive: norm,
      volumeId: `\\\\?\\Volume{mock-${norm[0]}}\\`,
      fileSystem: vol?.fileSystem ?? 'NTFS',
      driveType: 3,
      busType: 'NVMe',
      isReadOnly: false,
      error: null
    });
  }

  async getEnvironmentInfo(): Promise<MaintenanceEnvironmentInfo> {
    const [sysInfo, cleanupScan, winVol] = await Promise.all([
      this.hardware.getSystemInfo(false),
      this.cleanup.scan(),
      this.resolveWindowsVolume()
    ]);

    this.lastReviewedVolumeId = winVol.valid ? winVol.volumeId : null;

    const scopes: TempScopePreview[] = [];
    this.lastTempPreview.clear();
    this.lastTempScanId = cleanupScan.scanId;

    for (const scope of ['user-temp', 'windows-temp'] as const) {
      const cat = cleanupScan.categories.find((c) => c.id === scope);
      const loc = cat?.location ?? 'Não disponível';
      const driveMatch = loc.match(/^([A-Za-z]:)(?:[\\/]|$)/);
      const scopeDrive = driveMatch?.[1]?.toUpperCase() ?? null;
      const isSecondaryInternalDrive = Boolean(
        cat?.accessible && scopeDrive && winVol.drive && scopeDrive !== winVol.drive
      );
      const preview: TempScopePreview = {
        scope,
        label: cat?.name ?? (scope === 'user-temp' ? 'Temporários do usuário (%TEMP%)' : 'Temporários do sistema (%SystemRoot%\\Temp)'),
        path: loc,
        drive: scopeDrive,
        isSecondaryInternalDrive,
        requiresAdmin: scope === 'windows-temp',
        accessible: Boolean(cat?.accessible),
        fileCount: cat?.fileCount ?? 0,
        estimatedBytes: cat?.reclaimableBytes ?? 0,
        sampleFiles: cat?.sampleFiles ?? [],
        error: cat?.error ?? null
      };
      scopes.push(preview);
      this.lastTempPreview.set(scope, preview);
    }

    return {
      checkedAt: Date.now(),
      systemDrive: winVol.drive,
      systemDriveValid: winVol.valid,
      systemDriveFileSystem: winVol.fileSystem,
      systemDriveBusType: winVol.busType,
      systemVolumeId: winVol.volumeId,
      systemDriveBlockReason: winVol.reason,
      userIsAdmin: Boolean(sysInfo.os.userIsAdmin),
      tempScanId: cleanupScan.scanId,
      tempScopes: scopes
    };
  }

  /**
   * Congela um plano imutável de limpeza de temporários a partir da prévia atual (sem excluir nada).
   */
  async prepareTempCleanupPlan(
    tempScopes: readonly TempScopeId[],
    scanId?: string
  ): Promise<CleanupExecutionPlanPreview> {
    const uniqueScopes = Array.from(new Set(tempScopes));
    if (uniqueScopes.length === 0) {
      throw new Error('TEMP_SCOPE_REQUIRED: Selecione ao menos um escopo de temporários (%TEMP% ou %SystemRoot%\\Temp).');
    }
    return this.cleanup.preparePlan({
      scanId: scanId ?? this.lastTempScanId ?? undefined,
      categories: uniqueScopes
    });
  }

  async startMaintenance(req: MaintenanceRunRequest): Promise<MaintenanceQueueState> {
    if (req.confirmed !== true) {
      throw new Error('CONFIRMATION_REQUIRED: Confirmação explícita obrigatória.');
    }
    if (this.queue.running) {
      throw new Error('MAINTENANCE_ALREADY_RUNNING: Já existe uma fila de manutenção em andamento.');
    }
    if (!Array.isArray(req.operations) || req.operations.length === 0) {
      throw new Error('EMPTY_SELECTION: Selecione ao menos uma operação de manutenção.');
    }

    const opSet = new Set(req.operations);
    if (opSet.has('clean-temp')) {
      if (!req.confirmTempCleanup) {
        throw new Error('TEMP_CONFIRMATION_REQUIRED: Confirmação específica obrigatória para limpar temporários.');
      }
      if (!req.tempScopes || req.tempScopes.length === 0) {
        throw new Error('TEMP_SCOPE_REQUIRED: Selecione ao menos um escopo de temporários (%TEMP% ou %SystemRoot%\\Temp).');
      }
      if (!req.tempPlanId) {
        throw new Error(
          'TEMP_PLAN_REQUIRED: Prepare e confirme o plano imutável de prévia de temporários antes de executar.'
        );
      }
      const pendingPlan = this.cleanup.getPlanPreview(req.tempPlanId);
      if (!pendingPlan) {
        throw new Error(
          'TEMP_PLAN_INVALID: O plano de limpeza de temporários não foi encontrado ou já foi utilizado. Gere uma nova prévia.'
        );
      }
      const reqScopeSet = new Set(req.tempScopes);
      const planScopeSet = new Set(pendingPlan.categories);
      const scopesMatch =
        reqScopeSet.size === planScopeSet.size &&
        Array.from(reqScopeSet).every((s) => planScopeSet.has(s));
      if (!scopesMatch) {
        throw new Error(
          'TEMP_PLAN_MISMATCH: Os escopos selecionados diferem do plano de prévia congelado. Gere uma nova prévia.'
        );
      }
    }
    if (opSet.has('chkdsk-fix') && !req.confirmChkdskFix) {
      throw new Error('CHKDSK_CONFIRMATION_REQUIRED: Confirmação específica obrigatória para reparar ou agendar CHKDSK /f.');
    }

    // Ordenação canônica garantindo DISM antes do SFC
    const orderedOps = CANONICAL_ORDER.filter((id) => opSet.has(id));

    // Reserva imediata e síncrona da trava global e da fila ANTES de qualquer await
    const now = Date.now();
    const runId = `maint-${now}-${crypto.randomBytes(3).toString('hex')}`;
    const lockHandle = globalWindowsOpLock.acquire(`maintenance:${runId}`, 'Manutenção do sistema');
    let handoffToLoop = false;
    try {
      this.queue = {
        runId,
        running: true,
        stopAfterCurrent: false,
        startedAt: now,
        finishedAt: null,
        restorePoint: req.createRestorePoint
          ? { status: 'creating', message: 'Criando ponto de restauração do Windows…' }
          : { status: 'not-requested', message: '' },
        items: orderedOps.map((id) => ({
          id,
          title: OP_TITLES[id],
          status: 'queued',
          progressPct: null,
          startedAt: null,
          finishedAt: null,
          durationMs: null,
          exitCode: null,
          summary: req.createRestorePoint ? 'Aguardando criação do ponto de restauração.' : 'Na fila.',
          outputExcerpt: null,
          error: null
        }))
      };
      this.emitChange();

      // Cria ponto de restauração antes de iniciar, se solicitado (com liberação garantida em erro/exceção)
      let restorePoint: RestorePointResult = { status: 'not-requested', message: '' };
      if (req.createRestorePoint) {
        try {
          restorePoint = await this.executor.createRestorePoint();
        } catch (err) {
          const detail = err instanceof Error ? err.message : String(err);
          restorePoint = {
            status: 'failed',
            message: `Não foi possível criar o ponto de restauração: ${sanitizeConsoleOutput(detail, 220)}`
          };
        }
        if (
          (restorePoint.status === 'failed' || restorePoint.status === 'unavailable') &&
          !req.continueIfRestorePointFails
        ) {
          this.queue = {
            runId,
            running: false,
            stopAfterCurrent: false,
            startedAt: now,
            finishedAt: Date.now(),
            restorePoint,
            items: orderedOps.map((id) => ({
              id,
              title: OP_TITLES[id],
              status: 'not-started',
              progressPct: null,
              startedAt: null,
              finishedAt: null,
              durationMs: null,
              exitCode: null,
              summary: 'Aguardando decisão após falha/indisponibilidade do ponto de restauração.',
              outputExcerpt: null,
              error: null
            }))
          };
          this.emitChange();
          return this.getQueueState();
        }

        this.queue = {
          ...this.queue,
          restorePoint,
          items: this.queue.items.map((item) => ({ ...item, summary: 'Na fila.' }))
        };
        this.emitChange();
      }

      handoffToLoop = true;
      this.activeRunPromise = this.processQueue(req).finally(() => {
        this.activeRunPromise = null;
        lockHandle.release();
      });

      return this.getQueueState();
    } finally {
      if (!handoffToLoop) {
        lockHandle.release();
      }
    }
  }

  requestStopAfterCurrent(): MaintenanceQueueState {
    if (!this.queue.running) return this.getQueueState();
    this.queue = { ...this.queue, stopAfterCurrent: true };
    this.logger?.info('maintenance', 'Usuário solicitou parar manutenção após a operação atual.');
    this.emitChange();
    return this.getQueueState();
  }

  exportLogText(): string {
    const lines: string[] = [
      'CoreShift — Relatório de Manutenção do Sistema',
      `Execução: ${this.queue.runId ?? 'nenhuma'}`,
      `Início: ${this.queue.startedAt ? new Date(this.queue.startedAt).toISOString() : 'N/A'}`,
      `Ponto de restauração: ${this.queue.restorePoint.status}${this.queue.restorePoint.message ? ` — ${this.queue.restorePoint.message}` : ''}`,
      ''
    ];
    for (const item of this.queue.items) {
      lines.push(`[${item.status.toUpperCase()}] ${item.title}`);
      if (item.durationMs !== null) lines.push(`  Duração: ${item.durationMs} ms | Código: ${item.exitCode ?? 'N/A'}`);
      if (item.summary) lines.push(`  Resumo: ${item.summary}`);
      if (item.error) lines.push(`  Erro: ${item.error}`);
      if (item.outputExcerpt) lines.push(`  Saída:\n${item.outputExcerpt.slice(0, 1500)}`);
      lines.push('');
    }
    return sanitizeOutput(lines.join('\n'));
  }

  private async processQueue(req: MaintenanceRunRequest): Promise<void> {
    const hasDismInQueue = this.queue.items.some((i) => i.id === 'dism-restore');
    const hasChkdskScanInQueue = this.queue.items.some((i) => i.id === 'chkdsk-scan');
    const expectedVolumeId = req.expectedSystemVolumeId ?? this.lastReviewedVolumeId;
    const runId = this.queue.runId ?? `maint-${Date.now()}`;
    const sysInfoForHistory = await this.hardware.getSystemInfo(false).catch(() => null);
    const isAdmin = Boolean(sysInfoForHistory?.os.userIsAdmin);
    const preVolForHistory = await this.resolveWindowsVolume().catch(() => null);
    const baseDrive = preVolForHistory?.drive ?? null;
    const baseVolShort = shortenVolumeId(preVolForHistory?.volumeId);
    let dismSucceeded = false;
    let chkdskScanOutcome: 'clean' | 'issue' | 'failed' | null = null;

    try {
      for (const item of this.queue.items) {
        const opCommand = OP_COMMAND_LABELS[item.id].replace('<unidade>', baseDrive ?? 'N/A');

        if (this.queue.stopAfterCurrent) {
          item.status = 'not-started';
          item.summary = 'Não iniciado (manutenção interrompida a pedido do usuário).';
          item.finishedAt = Date.now();
          try {
            this.db.recordMaintenanceRunStart({
              id: `mrun-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
              runId,
              opId: item.id,
              title: item.title,
              command: opCommand,
              targetDrive: baseDrive,
              volumeIdShort: baseVolShort,
              isAdmin,
              startedAt: item.finishedAt,
              initialStatus: 'not-started',
              summary: item.summary
            });
          } catch {
            // já marcado como não iniciado
          }
          this.recordHistory(item);
          this.emitChange();
          continue;
        }

        // SFC na mesma fila só executa mediante sucesso explícito do DISM
        if (item.id === 'sfc-scan' && hasDismInQueue && !dismSucceeded) {
          item.status = 'awaiting-decision';
          item.summary =
            'Pendente de decisão: o DISM /RestoreHealth não concluiu com sucesso. Você pode executar o sfc /scannow individualmente se desejar.';
          item.finishedAt = Date.now();
          try {
            this.db.recordMaintenanceRunStart({
              id: `mrun-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
              runId,
              opId: item.id,
              title: item.title,
              command: opCommand,
              targetDrive: baseDrive,
              volumeIdShort: baseVolShort,
              isAdmin,
              startedAt: item.finishedAt,
              initialStatus: 'awaiting-decision',
              summary: item.summary
            });
          } catch {
            // ignore
          }
          this.recordHistory(item);
          this.emitChange();
          continue;
        }

        // CHKDSK /f na mesma fila só executa quando necessário (se /scan rodou antes)
        if (item.id === 'chkdsk-fix' && hasChkdskScanInQueue) {
          const skipStatus = chkdskScanOutcome === 'clean' ? 'not-needed' : 'awaiting-decision';
          item.status = skipStatus;
          item.summary =
            skipStatus === 'not-needed'
              ? 'Não necessário: a verificação online (chkdsk /scan) não encontrou erros no volume.'
              : 'Pendente de decisão: a verificação online (chkdsk /scan) indicou problema ou falhou. Revise e execute chkdsk /f individualmente se desejar.';
          item.finishedAt = Date.now();
          try {
            this.db.recordMaintenanceRunStart({
              id: `mrun-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
              runId,
              opId: item.id,
              title: item.title,
              command: opCommand,
              targetDrive: baseDrive,
              volumeIdShort: baseVolShort,
              isAdmin,
              startedAt: item.finishedAt,
              initialStatus: skipStatus,
              summary: item.summary
            });
          } catch {
            // ignore
          }
          this.recordHistory(item);
          this.emitChange();
          continue;
        }

        // Grava o início no banco ANTES de executar; se falhar em operação que altera o sistema, bloqueia!
        const startedAt = Date.now();
        const runRowId = `mrun-${startedAt}-${crypto.randomBytes(3).toString('hex')}`;
        let startRecorded = false;
        try {
          this.db.recordMaintenanceRunStart({
            id: runRowId,
            runId,
            opId: item.id,
            title: item.title,
            command: opCommand,
            targetDrive: baseDrive,
            volumeIdShort: baseVolShort,
            isAdmin,
            startedAt
          });
          startRecorded = true;
        } catch (dbErr) {
          const detail = dbErr instanceof Error ? dbErr.message : String(dbErr);
          if (SYSTEM_ALTERING_OPS.has(item.id)) {
            item.startedAt = startedAt;
            item.finishedAt = Date.now();
            item.durationMs = 0;
            item.status = 'failed';
            item.error = `Não foi possível gravar o registro inicial no histórico (${detail}); operação que altera o sistema foi bloqueada por segurança.`;
            item.summary = item.error;
            this.emitChange();
            continue;
          }
          item.historyWarning = `Não foi possível gravar o início no histórico (${detail}).`;
        }

        item.startedAt = startedAt;
        item.status = 'running';
        item.elapsedMs = 0;
        item.slowRunning = false;
        item.terminationReason = null;
        item.summary = 'Executando...';
        this.emitChange();

        const runLong = async (
          binary: LongAllowedBinary,
          args: readonly string[],
          fallbackTimeoutMs = 120000
        ): Promise<ExecResult> => {
          if (this.executor.runLongCommand) {
            return this.executor.runLongCommand(binary, args, {
              onProgress: (p) => {
                item.elapsedMs = p.elapsedMs;
                item.progressPct = p.progressPct;
                item.slowRunning = p.slowRunning;
                if (p.outputExcerpt) {
                  item.outputExcerpt = sanitizeOutput(p.outputExcerpt).slice(-4000);
                }
                if (p.slowRunning) {
                  item.summary =
                    'Demorando mais que o normal — aguardando conclusão do Windows (o CoreShift não encerra reparos à força).';
                }
                this.emitChange();
              },
              onSlow: (elapsed) => {
                item.elapsedMs = elapsed;
                item.slowRunning = true;
                item.summary =
                  'Demorando mais que o normal — aguardando conclusão do Windows (o CoreShift não encerra reparos à força).';
                this.emitChange();
              }
            });
          }
          return this.executor.runCommand(binary, args, fallbackTimeoutMs);
        };

        try {
          if (item.id === 'dism-restore') {
            const res = await runLong('dism', ['/Online', '/Cleanup-Image', '/RestoreHealth']);
            const out = sanitizeOutput(`${res.stdout}\n${res.stderr}`);
            item.exitCode = res.exitCode;
            item.terminationReason = res.terminationReason ?? (res.exitCode === 0 ? 'completed' : 'native-exit-code');
            item.outputExcerpt = out.slice(-4000);
            const needsAdmin = isElevationRequiredError(res.exitCode, out);
            const needsSource = /0x800f081f/i.test(out);
            if (res.exitCode === 3010 && !needsAdmin) {
              dismSucceeded = true;
              item.status = 'reboot-required';
              item.summary =
                'Repositório de componentes reparado com sucesso; reinicialização necessária para finalizar alterações.';
            } else if (res.exitCode === 0 && !needsAdmin) {
              dismSucceeded = true;
              item.status = 'success';
              item.summary = 'Repositório de componentes reparado com sucesso.';
            } else {
              item.status = 'failed';
              item.error = needsAdmin
                ? 'Exige execução como Administrador.'
                : needsSource
                  ? 'O Windows precisa de uma fonte de reparação (imagem WIM/ESD ou Windows Update acessível — erro 0x800f081f).'
                  : `DISM encerrou com código ${res.exitCode}.`;
              item.summary = item.error;
            }
          } else if (item.id === 'sfc-scan') {
            const res = await runLong('sfc', ['/scannow']);
            const out = sanitizeOutput(`${res.stdout}\n${res.stderr}`);
            item.exitCode = res.exitCode;
            item.terminationReason = res.terminationReason ?? (res.exitCode === 0 ? 'completed' : 'native-exit-code');
            item.outputExcerpt = out.slice(-4000);
            const parsedSfc = interpretSfcResult(res.exitCode, out);
            item.status = parsedSfc.status;
            item.summary = parsedSfc.summary;
            item.error = parsedSfc.error;
          } else if (item.id === 'chkdsk-scan') {
            const winVol = await this.resolveWindowsVolume();
            if (!winVol.valid || !winVol.drive) {
              chkdskScanOutcome = 'failed';
              item.status = 'failed';
              item.error = winVol.reason ?? 'Volume do Windows não confirmado para CHKDSK.';
              item.summary = item.error;
            } else if (expectedVolumeId && winVol.volumeId !== expectedVolumeId) {
              chkdskScanOutcome = 'failed';
              item.status = 'failed';
              item.error = 'O volume do Windows mudou desde a revisão. Atualize a prévia e faça nova revisão antes de executar o CHKDSK.';
              item.summary = item.error;
            } else {
              const res = await runLong('chkdsk', [winVol.drive, '/scan']);
              const out = sanitizeOutput(`${res.stdout}\n${res.stderr}`);
              item.exitCode = res.exitCode;
              item.terminationReason = res.terminationReason ?? (res.exitCode === 0 ? 'completed' : 'native-exit-code');
              item.outputExcerpt = out.slice(-4000);
              const parsed = interpretChkdskResult({
                mode: 'scan',
                drive: winVol.drive,
                exitCode: res.exitCode,
                bootScheduleProven: false
              });
              item.status = parsed.status;
              item.summary = parsed.summary;
              item.error = parsed.error;
              chkdskScanOutcome = parsed.scanClean
                ? 'clean'
                : parsed.status === 'failed'
                  ? 'failed'
                  : 'issue';
            }
          } else if (item.id === 'chkdsk-fix') {
            const winVol = await this.resolveWindowsVolume();
            if (!winVol.valid || !winVol.drive) {
              item.status = 'failed';
              item.error = winVol.reason ?? 'Volume do Windows não confirmado para CHKDSK.';
              item.summary = item.error;
            } else if (expectedVolumeId && winVol.volumeId !== expectedVolumeId) {
              item.status = 'failed';
              item.error = 'O volume do Windows mudou desde a revisão. Atualize a prévia e faça nova revisão antes de executar o CHKDSK.';
              item.summary = item.error;
            } else {
              const bootBefore = this.executor.readBootExecute
                ? await this.executor.readBootExecute().catch(() => null)
                : null;
              const res = await runLong('chkdsk', [winVol.drive, '/f'], 60000);
              const bootAfter = this.executor.readBootExecute
                ? await this.executor.readBootExecute().catch(() => null)
                : null;
              const out = sanitizeOutput(`${res.stdout}\n${res.stderr}`);
              item.exitCode = res.exitCode;
              item.terminationReason = res.terminationReason ?? (res.exitCode === 0 ? 'completed' : 'native-exit-code');
              item.outputExcerpt = out.slice(-4000);
              const bootScheduleProven = hasChkdskBootScheduleChange(bootBefore, bootAfter);
              const parsed = interpretChkdskResult({
                mode: 'fix',
                drive: winVol.drive,
                exitCode: res.exitCode,
                bootScheduleProven
              });
              item.status = parsed.status;
              item.summary = parsed.summary;
              item.error = parsed.error;
              item.scheduleUnconfirmed = parsed.scheduleUnconfirmed ?? false;
              item.manualCommand = parsed.manualCommand ?? null;
            }
        } else if (item.id === 'flush-dns') {
          const dnsRes = await this.network.flushDns();
          item.exitCode = dnsRes.ok ? 0 : 1;
          item.outputExcerpt = sanitizeOutput(dnsRes.message);
          item.status = dnsRes.ok ? 'success' : 'failed';
          item.summary = dnsRes.message;
          if (!dnsRes.ok) item.error = dnsRes.message;
        } else if (item.id === 'clean-temp') {
          const planId = req.tempPlanId;
          if (!planId) {
            throw new Error(
              'TEMP_PLAN_REQUIRED: Plano imutável de prévia ausente para limpeza de temporários.'
            );
          }
          const planPreview = this.cleanup.getPlanPreview(planId);
          const estimatedBytes =
            planPreview?.totalBytes ??
            req.tempScopes.reduce(
              (acc, s) => acc + (this.lastTempPreview.get(s)?.estimatedBytes ?? 0),
              0
            );
          const rep = await this.cleanup.executePlan(planId, true);
          item.exitCode = rep.errors.length === 0 ? 0 : 1;
          item.cleanupMetrics = {
            estimatedBytes,
            removedBytes: rep.reclaimedBytes,
            removedFiles: rep.deletedFiles,
            skippedFiles: rep.skippedFiles
          };
          item.status = rep.errors.length === 0 ? 'success' : 'inconclusive';
          item.summary = `${rep.deletedFiles} arquivo(s) removidos (${rep.reclaimedBytes} bytes efetivamente liberados; estimativa prévia: ${estimatedBytes} bytes); ${rep.skippedFiles} em uso/ignorados.`;
          if (rep.errors.length > 0) {
            item.error = rep.errors.join(' | ');
          }
        }
      } catch (err) {
        item.status = 'failed';
        if (err instanceof ExecError) {
          item.terminationReason = err.details?.terminationReason ?? null;
          item.error =
            err.details?.terminationReason === 'requested-termination'
              ? 'O processo foi encerrado antes da conclusão; o serviço do Windows pode continuar executando o reparo em segundo plano.'
              : err.message;
        } else {
          item.error = err instanceof Error ? err.message : String(err);
        }
        item.summary = item.error;
      }

        item.finishedAt = Date.now();
        item.durationMs = item.startedAt ? item.finishedAt - item.startedAt : 0;
        if (startRecorded) {
          try {
            this.db.updateMaintenanceRunFinish(runRowId, {
              status: item.status,
              exitCode: item.exitCode,
              terminationReason: item.terminationReason ?? null,
              durationMs: item.durationMs,
              summary: item.summary,
              error: item.error,
              finishedAt: item.finishedAt
            });
          } catch (dbErr) {
            const detail = dbErr instanceof Error ? dbErr.message : String(dbErr);
            item.historyWarning = `A operação foi concluída, mas não foi possível salvar o resultado final no histórico (${detail}). Não repita automaticamente.`;
            this.logger?.warn('maintenance', item.historyWarning);
          }
        }
        this.recordHistory(item);
        this.emitChange();
      }
    } finally {
      this.queue = { ...this.queue, running: false, finishedAt: Date.now() };
      this.emitChange();
    }
  }

  /**
   * Lista somente leitura do histórico de execuções da Manutenção do sistema (`maintenance_runs`),
   * sanitizando qualquer identificador completo de volume ou caminho com nome de usuário.
   */
  listHistory(limit = 100): MaintenanceRunHistoryRecord[] {
    const safeLimit = Math.max(1, Math.min(200, Math.floor(limit)));
    return this.db.listMaintenanceRuns(safeLimit).map((r) => ({
      id: r.id,
      runId: r.runId,
      opId: r.opId,
      title: sanitizeOutput(r.title),
      command: sanitizeOutput(r.command),
      targetDrive: normalizeDriveLetter(r.targetDrive),
      volumeIdShort: shortenVolumeId(r.volumeIdShort),
      isAdmin: Boolean(r.isAdmin),
      status: r.status,
      exitCode: r.exitCode,
      terminationReason: r.terminationReason,
      durationMs: r.durationMs,
      summary: r.summary ? sanitizeOutput(r.summary) : null,
      error: r.error ? sanitizeOutput(r.error) : null,
      startedAt: r.startedAt,
      finishedAt: r.finishedAt
    }));
  }

  /**
   * Conta execuções com `status === 'unknown-result'` ainda não dispensadas pelo usuário.
   * O registro permanece intacto no Histórico (`listHistory`), mas o aviso não volta a incomodar após ciência.
   */
  getUnacknowledgedUnknownCount(): number {
    const ackTs = this.db.getKvState<number>('maintenance.unknown_ack_ts') ?? 0;
    const runs = this.db.listMaintenanceRuns(200);
    return runs.filter((r) => r.status === 'unknown-result' && r.startedAt > ackTs).length;
  }

  /**
   * Grava a ciência do usuário sobre execuções anteriores com "Resultado desconhecido".
   * Mantém todos os registros no Histórico; apenas novos casos posteriores voltarão a exibir o aviso.
   */
  acknowledgeUnknownResults(): { acknowledgedAt: number } {
    const runs = this.db.listMaintenanceRuns(200);
    const maxTs = runs
      .filter((r) => r.status === 'unknown-result')
      .reduce((acc, r) => Math.max(acc, r.startedAt), Date.now());
    const ackTs = Math.max(maxTs, Date.now());
    this.db.setKvState('maintenance.unknown_ack_ts', ackTs);
    return { acknowledgedAt: ackTs };
  }

  private recordHistory(item: MaintenanceOpResult): void {
    // A tabela dedicada `maintenance_runs` (exibida em Histórico → Manutenção do sistema)
    // é o registro principal das execuções de manutenção, evitando duplicação no histórico geral.
    this.logger?.info('maintenance', `${item.title}: ${item.status} (${item.durationMs ?? 0}ms)`);
  }

  private emitChange(): void {
    this.onQueueChanged?.(this.getQueueState());
  }
}
