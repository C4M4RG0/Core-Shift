import { randomUUID } from 'node:crypto';
import type { AppLogger } from '@core/storage/logger';
import type {
  DeepCleanEligibleIdsRequest,
  DeepCleanEligibleIdsResult,
  DeepCleanExecutionPlan,
  DeepCleanExecutionReport,
  DeepCleanQuarantineSummary,
  DeepCleanPurgeAllResult,
  DeepCleanRestoreResult,
  DeepCleanRule,
  DeepCleanScanMode,
  DeepCleanScanPageRequest,
  DeepCleanScanPageResult,
  DeepCleanScanSession,
  DeepCleanSelectionSummary,
  DeepCleanSelectionSummaryRequest,
  DeepCleanVolumeInfo,
  ExternalCatalogStatus,
  UnregisteredQuarantineFile
} from '@shared/types/deep-clean';
import { DEEP_CLEAN_CATALOG_VERSION, DEEP_CLEAN_INITIAL_CATALOG } from './catalog';
import { listWindowsVolumes, type DeepCleanVolumeProvider } from './volume-provider';
import { parseWinapp2Subset } from './winapp2-parser';
import { defaultEnumeratorFs, type EnumeratorFsAdapter } from './enumerator';
import { defaultExecutionFsOps, type ExecutionFsOps } from './plan-executor';
import { getDefaultPathEnv, type PathEnvMap } from './path-expander';
import type { QuarantineManager } from './quarantine-manager';
import {
  cloneExecutionReport,
  cloneSession,
  type StoredPlan,
  type StoredSession
} from './session-types';
import {
  buildExecutionPlan,
  initPlanExecutionReport,
  runPlanExecutionLoop,
  validateStoredPlanForExecution,
  type ExecutePlanOptions
} from './session-plan-runner';
import {
  buildSessionPage,
  computeEligibleSafeIds,
  computeSelectionSummary,
  formatSessionSanitizedExport,
  runDeepCleanScanLoop
} from './session-scan-runner';

const MAX_RETAINED_SESSIONS = 5;

export class DeepCleanSessionController {
  private readonly sessions = new Map<string, StoredSession>();
  private readonly plans = new Map<string, StoredPlan>();
  private readonly progressListeners = new Set<(session: DeepCleanScanSession) => void>();
  private readonly execListeners = new Set<(report: DeepCleanExecutionReport) => void>();
  private externalCatalog: {
    enabled: boolean;
    sourceLabel: string;
    sha256: string;
    importedAt: number;
    rules: DeepCleanRule[];
    rejectedCount: number;
    sampleRejected: Array<{ section: string; reason: string }>;
  } | null = null;

  constructor(
    private readonly logger?: AppLogger,
    private readonly catalog: readonly DeepCleanRule[] = DEEP_CLEAN_INITIAL_CATALOG,
    private readonly envProvider: () => PathEnvMap = getDefaultPathEnv,
    private readonly fsAdapter: EnumeratorFsAdapter = defaultEnumeratorFs,
    private readonly quarantine?: QuarantineManager,
    private readonly execFsOps: ExecutionFsOps = defaultExecutionFsOps,
    private readonly volumeProvider: DeepCleanVolumeProvider = listWindowsVolumes
  ) {}

  async listVolumes(): Promise<DeepCleanVolumeInfo[]> {
    return this.volumeProvider();
  }

  subscribeExecProgress(listener: (report: DeepCleanExecutionReport) => void): () => void {
    this.execListeners.add(listener);
    return () => {
      this.execListeners.delete(listener);
    };
  }

  private emitExecProgress(report: DeepCleanExecutionReport): void {
    const snap = cloneExecutionReport(report);
    for (const fn of this.execListeners) {
      try {
        fn(snap);
      } catch {
        // ignora erro de assinante
      }
    }
  }

  getCatalog(): { version: string; rules: DeepCleanRule[] } {
    const extRules = this.externalCatalog?.enabled ? this.externalCatalog.rules : [];
    return {
      version: DEEP_CLEAN_CATALOG_VERSION,
      rules: [...this.catalog, ...extRules].map((r) => ({ ...r }))
    };
  }

  getExternalCatalogStatus(): ExternalCatalogStatus {
    if (!this.externalCatalog) {
      return {
        installed: false,
        enabled: false,
        sourceLabel: null,
        sha256: null,
        license: null,
        importedAt: null,
        acceptedCount: 0,
        rejectedCount: 0,
        sampleRejected: []
      };
    }
    return {
      installed: true,
      enabled: this.externalCatalog.enabled,
      sourceLabel: this.externalCatalog.sourceLabel,
      sha256: this.externalCatalog.sha256,
      license: 'CC-BY-SA-4.0 (catálogo externo)',
      importedAt: this.externalCatalog.importedAt,
      acceptedCount: this.externalCatalog.rules.length,
      rejectedCount: this.externalCatalog.rejectedCount,
      sampleRejected: this.externalCatalog.sampleRejected.slice(0, 20)
    };
  }

  importExternalWinapp2(rawIni: string, sourceLabel: string): ExternalCatalogStatus {
    const parsed = parseWinapp2Subset(rawIni, sourceLabel, this.envProvider());
    this.externalCatalog = {
      enabled: false,
      sourceLabel: parsed.sourceLabel,
      sha256: parsed.sha256,
      importedAt: Date.now(),
      rules: parsed.acceptedRules,
      rejectedCount: parsed.rejectedEntries.length,
      sampleRejected: parsed.rejectedEntries.slice(0, 20)
    };
    this.logger?.info(
      'deep-clean',
      `Catálogo externo importado (inativo): ${sourceLabel} — ${parsed.acceptedRules.length} aceitas, ${parsed.rejectedEntries.length} rejeitadas`
    );
    return this.getExternalCatalogStatus();
  }

  setExternalCatalogEnabled(enabled: boolean): ExternalCatalogStatus {
    if (!this.externalCatalog) {
      throw new Error('Nenhum catálogo externo foi importado.');
    }
    this.externalCatalog.enabled = enabled;
    this.logger?.info('deep-clean', `Catálogo externo ${enabled ? 'ativado' : 'desativado'} pelo usuário.`);
    return this.getExternalCatalogStatus();
  }

  subscribeProgress(listener: (session: DeepCleanScanSession) => void): () => void {
    this.progressListeners.add(listener);
    return () => {
      this.progressListeners.delete(listener);
    };
  }

  private emitProgress(session: DeepCleanScanSession): void {
    const snap = cloneSession(session);
    for (const fn of this.progressListeners) {
      try {
        fn(snap);
      } catch {
        // ignora erro de assinante
      }
    }
  }

  private pruneOldSessions(): void {
    while (this.sessions.size >= MAX_RETAINED_SESSIONS) {
      const oldestKey = this.sessions.keys().next().value;
      if (!oldestKey) break;
      const old = this.sessions.get(oldestKey);
      if (old && old.session.status === 'running') {
        old.abortController.abort();
      }
      this.sessions.delete(oldestKey);
    }
  }

  private createStoredSession(mode: DeepCleanScanMode, volumeIds?: readonly string[]): StoredSession {
    this.pruneOldSessions();
    const sessionId = `dcs-${randomUUID()}`;
    const session: DeepCleanScanSession = {
      sessionId,
      catalogVersion: DEEP_CLEAN_CATALOG_VERSION,
      mode,
      status: 'running',
      startedAt: Date.now(),
      finishedAt: null,
      durationMs: 0,
      currentCategory: null,
      currentRuleId: null,
      scannedFiles: 0,
      matchedCandidates: 0,
      inaccessibleCount: 0,
      reparseSkippedCount: 0,
      hardLinkDedupedCount: 0,
      overlapDedupedCount: 0,
      totalLogicalBytes: 0,
      totalEstimatedReclaimableBytes: 0,
      warnings: [],
      categories: [],
      selectedVolumeIds: volumeIds ? [...volumeIds] : undefined,
      selectedVolumeLetters: undefined,
      rulesOutsideSelectedVolumes: 0
    };
    const stored: StoredSession = {
      session,
      candidates: [],
      candidateMetaById: new Map(),
      abortController: new AbortController()
    };
    this.sessions.set(sessionId, stored);
    return stored;
  }

  startScan(opts: {
    mode?: DeepCleanScanMode;
    ruleIds?: readonly string[];
    volumeIds?: readonly string[];
  } = {}): DeepCleanScanSession {
    const mode: DeepCleanScanMode = opts.mode ?? 'quick';
    const selectedRules = this.selectRules(mode, opts.ruleIds);
    const stored = this.createStoredSession(mode, opts.volumeIds);
    this.emitProgress(stored.session);
    void runDeepCleanScanLoop({
      stored,
      rules: selectedRules,
      requestedVolumeIds: opts.volumeIds,
      envProvider: this.envProvider,
      fsAdapter: this.fsAdapter,
      volumeProvider: this.volumeProvider,
      emitProgress: (s) => this.emitProgress(s),
      logger: this.logger
    });
    return cloneSession(stored.session);
  }

  async runScanToCompletion(opts: {
    mode?: DeepCleanScanMode;
    ruleIds?: readonly string[];
    volumeIds?: readonly string[];
  } = {}): Promise<DeepCleanScanSession> {
    const mode: DeepCleanScanMode = opts.mode ?? 'quick';
    const selectedRules = this.selectRules(mode, opts.ruleIds);
    const stored = this.createStoredSession(mode, opts.volumeIds);
    await runDeepCleanScanLoop({
      stored,
      rules: selectedRules,
      requestedVolumeIds: opts.volumeIds,
      envProvider: this.envProvider,
      fsAdapter: this.fsAdapter,
      volumeProvider: this.volumeProvider,
      emitProgress: (s) => this.emitProgress(s),
      logger: this.logger
    });
    return cloneSession(stored.session);
  }

  createExecutionPlan(sessionId: string, candidateIds: readonly string[]): DeepCleanExecutionPlan {
    const stored = this.sessions.get(sessionId);
    if (!stored) {
      throw new Error(`Sessão de varredura não encontrada: ${sessionId}`);
    }
    const allRules = [
      ...this.catalog,
      ...(this.externalCatalog?.enabled ? this.externalCatalog.rules : [])
    ];
    const { storedPlan, publicPlan } = buildExecutionPlan(stored, candidateIds, allRules);
    this.plans.set(storedPlan.plan.planId, storedPlan);
    return publicPlan;
  }

  executePlan(
    planId: string,
    opts: ExecutePlanOptions,
    onFinished?: (report: DeepCleanExecutionReport) => void
  ): DeepCleanExecutionReport {
    const storedPlan = validateStoredPlanForExecution(this.plans.get(planId), planId, opts, Boolean(this.quarantine));
    storedPlan.executed = true;
    const report = initPlanExecutionReport(storedPlan, opts.useQuarantine);
    storedPlan.report = report;
    this.emitExecProgress(report);
    void runPlanExecutionLoop({
      storedPlan,
      useQuarantine: opts.useQuarantine,
      volumeProvider: this.volumeProvider,
      quarantine: this.quarantine,
      execFsOps: this.execFsOps,
      emitExecProgress: (r) => this.emitExecProgress(r),
      onFinished
    });
    return cloneExecutionReport(report);
  }

  async executePlanToCompletion(planId: string, opts: ExecutePlanOptions): Promise<DeepCleanExecutionReport> {
    const storedPlan = validateStoredPlanForExecution(this.plans.get(planId), planId, opts, Boolean(this.quarantine));
    storedPlan.executed = true;
    const report = initPlanExecutionReport(storedPlan, opts.useQuarantine);
    storedPlan.report = report;
    await runPlanExecutionLoop({
      storedPlan,
      useQuarantine: opts.useQuarantine,
      volumeProvider: this.volumeProvider,
      quarantine: this.quarantine,
      execFsOps: this.execFsOps,
      emitExecProgress: (r) => this.emitExecProgress(r)
    });
    return cloneExecutionReport(report);
  }

  stopPlanAfterCurrent(planId: string): DeepCleanExecutionReport | null {
    const storedPlan = this.plans.get(planId);
    if (!storedPlan?.report) return null;
    if (storedPlan.report.running) {
      storedPlan.report.stopAfterCurrent = true;
      this.emitExecProgress(storedPlan.report);
    }
    return cloneExecutionReport(storedPlan.report);
  }

  hasRunningExecution(): boolean {
    for (const storedPlan of this.plans.values()) {
      if (storedPlan.report?.running) return true;
    }
    return false;
  }

  listQuarantine(page = 1, pageSize = 50): DeepCleanQuarantineSummary {
    if (!this.quarantine) return { activeCount: 0, occupiedBytes: 0, page: 1, pageSize, totalPages: 1, items: [] };
    return this.quarantine.listSummary(page, pageSize);
  }

  async listQuarantineOrphans(): Promise<UnregisteredQuarantineFile[]> {
    if (!this.quarantine) return [];
    return this.quarantine.listUnregisteredQbinFiles();
  }

  async restoreQuarantineItem(id: string, overwrite = false): Promise<DeepCleanRestoreResult> {
    if (!this.quarantine) {
      return { restored: false, conflict: false, message: 'Quarentena indisponível.', restoredPath: null };
    }
    return this.quarantine.restoreItem(id, overwrite);
  }

  async purgeQuarantineItem(id: string): Promise<{ purged: boolean; freedBytes: number }> {
    if (!this.quarantine) return { purged: false, freedBytes: 0 };
    return this.quarantine.purgeItem(id);
  }

  async purgeAllQuarantineItems(): Promise<DeepCleanPurgeAllResult> {
    if (!this.quarantine) throw new Error('Quarentena indisponível.');
    return this.quarantine.purgeAllItems();
  }

  cancelScan(sessionId: string): DeepCleanScanSession | null {
    const stored = this.sessions.get(sessionId);
    if (!stored) return null;
    if (stored.session.status === 'running') {
      stored.abortController.abort();
    }
    return cloneSession(stored.session);
  }

  getStatus(sessionId: string): DeepCleanScanSession | null {
    const stored = this.sessions.get(sessionId);
    return stored ? cloneSession(stored.session) : null;
  }

  getPage(req: DeepCleanScanPageRequest): DeepCleanScanPageResult {
    return buildSessionPage(this.sessions.get(req.sessionId), req);
  }

  getEligibleSafeIds(req: DeepCleanEligibleIdsRequest): DeepCleanEligibleIdsResult {
    return computeEligibleSafeIds(this.sessions.get(req.sessionId), req);
  }

  summarizeSelection(req: DeepCleanSelectionSummaryRequest): DeepCleanSelectionSummary {
    return computeSelectionSummary(this.sessions.get(req.sessionId), req);
  }

  formatSanitizedExport(sessionId: string): { json: string; candidateCount: number } {
    const stored = this.sessions.get(sessionId);
    if (!stored) {
      throw new Error(`Sessão de varredura não encontrada: ${sessionId}`);
    }
    return formatSessionSanitizedExport(stored, this.envProvider());
  }

  private selectRules(mode: DeepCleanScanMode, ruleIds?: readonly string[]): DeepCleanRule[] {
    const allRules = [
      ...this.catalog,
      ...(this.externalCatalog?.enabled ? this.externalCatalog.rules : [])
    ];
    if (ruleIds && ruleIds.length > 0) {
      const set = new Set(ruleIds);
      return allRules.filter((r) => set.has(r.id));
    }
    if (mode === 'quick') {
      return allRules.filter((r) => r.risk === 'safe');
    }
    return allRules;
  }
}
