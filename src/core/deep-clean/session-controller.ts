import { createHash, randomUUID } from 'node:crypto';
import { access } from 'node:fs/promises';
import os from 'node:os';
import type { AppLogger } from '@core/storage/logger';
import type {
  DeepCleanCandidate,
  DeepCleanCategoryId,
  DeepCleanCategorySummary,
  DeepCleanEligibleIdsRequest,
  DeepCleanEligibleIdsResult,
  DeepCleanExecutionPlan,
  DeepCleanExecutionReport,
  DeepCleanPlanItem,
  DeepCleanPlanRiskGroup,
  DeepCleanPlanRiskRuleDetail,
  DeepCleanQuarantineSummary,
  DeepCleanRestoreResult,
  DeepCleanRule,
  DeepCleanScanMode,
  DeepCleanScanPageRequest,
  DeepCleanScanPageResult,
  DeepCleanScanSession,
  DeepCleanSelectionSummary,
  DeepCleanSelectionSummaryRequest,
  DeepCleanVolumeInfo,
  ExternalCatalogStatus
} from '@shared/types/deep-clean';
import { sortDeepCleanCandidates } from './candidate-sorter';
import { DEEP_CLEAN_CATALOG_VERSION, DEEP_CLEAN_INITIAL_CATALOG } from './catalog';
import {
  extractDriveLetterFromPath,
  listWindowsVolumes,
  type DeepCleanVolumeProvider
} from './volume-provider';
import { parseWinapp2Subset } from './winapp2-parser';
import { defaultEnumeratorFs, enumerateRuleRoot, type EnumeratorFsAdapter } from './enumerator';
import {
  defaultExecutionFsOps,
  executeFrozenTarget,
  type ExecutionFsOps,
  type FrozenPlanTarget
} from './plan-executor';
import {
  expandAuthorizedPath,
  getDefaultPathEnv,
  isForbiddenRootPath,
  toExtendedWindowsPath,
  type PathEnvMap
} from './path-expander';
import type { QuarantineManager } from './quarantine-manager';

interface StoredCandidateMeta {
  candidate: DeepCleanCandidate;
  rootAbs: string;
  dev: bigint;
  ino: bigint;
}

interface StoredSession {
  session: DeepCleanScanSession;
  candidates: DeepCleanCandidate[];
  candidateMetaById: Map<string, StoredCandidateMeta>;
  abortController: AbortController;
}

interface StoredPlan {
  plan: DeepCleanExecutionPlan;
  targets: FrozenPlanTarget[];
  executed: boolean;
  report: DeepCleanExecutionReport | null;
}

const MAX_RETAINED_SESSIONS = 5;
const PROGRESS_THROTTLE_MS = 250;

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
    const snap: DeepCleanExecutionReport = {
      ...report,
      counts: { ...report.counts },
      items: report.items.map((i) => ({ ...i }))
    };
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

  /**
   * Importa um catálogo externo Winapp2 em subconjunto estrito.
   * Por segurança, o catálogo entra DESATIVADO (enabled: false) até ativação explícita.
   */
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

  startScan(opts: {
    mode?: DeepCleanScanMode;
    ruleIds?: readonly string[];
    volumeIds?: readonly string[];
  } = {}): DeepCleanScanSession {
    this.pruneOldSessions();

    const mode: DeepCleanScanMode = opts.mode ?? 'quick';
    const selectedRules = this.selectRules(mode, opts.ruleIds);
    const sessionId = `dcs-${randomUUID()}`;
    const abortController = new AbortController();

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
      selectedVolumeIds: opts.volumeIds ? [...opts.volumeIds] : undefined,
      selectedVolumeLetters: undefined,
      rulesOutsideSelectedVolumes: 0
    };

    const stored: StoredSession = {
      session,
      candidates: [],
      candidateMetaById: new Map(),
      abortController
    };
    this.sessions.set(sessionId, stored);
    this.emitProgress(session);

    void this.runScanLoop(stored, selectedRules, opts.volumeIds);
    return cloneSession(session);
  }

  /**
   * Executa a varredura e aguarda a conclusão (útil para testes automatizados).
   */
  async runScanToCompletion(opts: {
    mode?: DeepCleanScanMode;
    ruleIds?: readonly string[];
    volumeIds?: readonly string[];
  } = {}): Promise<DeepCleanScanSession> {
    this.pruneOldSessions();
    const mode: DeepCleanScanMode = opts.mode ?? 'quick';
    const selectedRules = this.selectRules(mode, opts.ruleIds);
    const sessionId = `dcs-${randomUUID()}`;
    const abortController = new AbortController();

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
      selectedVolumeIds: opts.volumeIds ? [...opts.volumeIds] : undefined,
      selectedVolumeLetters: undefined,
      rulesOutsideSelectedVolumes: 0
    };

    const stored: StoredSession = {
      session,
      candidates: [],
      candidateMetaById: new Map(),
      abortController
    };
    this.sessions.set(sessionId, stored);
    await this.runScanLoop(stored, selectedRules, opts.volumeIds);
    return cloneSession(stored.session);
  }

  /**
   * Gera um plano imutável congelando metadados (rootAbs, dev, ino, size, mtimeMs)
   * exclusivamente para candidateIds válidos pertencentes à sessão.
   */
  createExecutionPlan(sessionId: string, candidateIds: readonly string[]): DeepCleanExecutionPlan {
    const stored = this.sessions.get(sessionId);
    if (!stored) {
      throw new Error(`Sessão de varredura não encontrada: ${sessionId}`);
    }
    if (stored.session.status === 'running') {
      throw new Error('Aguarde o término da varredura antes de criar um plano de execução.');
    }

    const targets: FrozenPlanTarget[] = [];
    const seen = new Set<string>();
    for (const cid of candidateIds) {
      if (seen.has(cid)) continue;
      seen.add(cid);
      const meta = stored.candidateMetaById.get(cid);
      if (!meta) {
        throw new Error(`Candidato não encontrado ou fora da sessão autorizada: ${cid}`);
      }
      if (meta.candidate.risk === 'protected') {
        throw new Error('Candidato protegido não é elegível para execução.');
      }
      if (isForbiddenRootPath(meta.candidate.fullPath) || isForbiddenRootPath(meta.rootAbs)) {
        throw new Error('Candidato bloqueado pela política de diretórios protegidos.');
      }
      targets.push({
        candidateId: meta.candidate.candidateId,
        ruleId: meta.candidate.ruleId,
        category: meta.candidate.category,
        risk: meta.candidate.risk,
        rootAbs: meta.rootAbs,
        fullPath: meta.candidate.fullPath,
        relativePath: meta.candidate.relativePath,
        fileName: meta.candidate.fileName,
        expectedBytes: meta.candidate.logicalBytes,
        expectedReclaimableBytes: meta.candidate.estimatedReclaimableBytes,
        expectedMtimeMs: meta.candidate.mtimeMs,
        expectedDev: meta.dev,
        expectedIno: meta.ino,
        expectedVolumeId: meta.candidate.volumeId,
        expectedVolumeLetter: meta.candidate.volumeLetter,
        recoveryMode: meta.candidate.recoveryMode
      });
    }

    if (targets.length === 0) {
      throw new Error('Selecione ao menos um candidato válido para criar o plano.');
    }

    const planId = `dcp-${randomUUID()}`;
    const planItems: DeepCleanPlanItem[] = targets.map((t) => ({
      candidateId: t.candidateId,
      ruleId: t.ruleId,
      category: t.category,
      risk: t.risk,
      fileName: t.fileName,
      relativePath: t.relativePath,
      logicalBytes: t.expectedBytes,
      estimatedReclaimableBytes: t.expectedReclaimableBytes,
      recoveryMode: t.recoveryMode
    }));

    // Hash SHA-256 canônico vinculando a confirmação ao identificador e conteúdo exato do plano
    const canonicalLines = [...targets]
      .sort((a, b) => a.candidateId.localeCompare(b.candidateId))
      .map((t) => `${t.candidateId}|${t.ruleId}|${t.risk}|${t.expectedBytes}|${t.expectedMtimeMs}`);
    const planDigest = createHash('sha256')
      .update(`${planId}\n${sessionId}\n${canonicalLines.join('\n')}`)
      .digest('hex');

    // Monta grupos de risco (safe, moderate, advanced) com regras, efeitos esperados e recuperação
    const allRulesMap = new Map<string, DeepCleanRule>();
    for (const r of this.catalog) allRulesMap.set(r.id, r);
    if (this.externalCatalog?.enabled) {
      for (const r of this.externalCatalog.rules) allRulesMap.set(r.id, r);
    }

    const riskOrder: Array<'advanced' | 'moderate' | 'safe'> = ['advanced', 'moderate', 'safe'];
    const riskGroups: DeepCleanPlanRiskGroup[] = [];
    for (const riskLevel of riskOrder) {
      const groupItems = planItems.filter((it) => it.risk === riskLevel);
      if (groupItems.length === 0) continue;

      const ruleDetailsMap = new Map<string, DeepCleanPlanRiskRuleDetail>();
      for (const it of groupItems) {
        const existing = ruleDetailsMap.get(it.ruleId);
        if (existing) {
          existing.itemCount += 1;
        } else {
          const ruleMeta = allRulesMap.get(it.ruleId);
          ruleDetailsMap.set(it.ruleId, {
            ruleId: it.ruleId,
            ruleName: ruleMeta?.name ?? it.ruleId,
            sideEffects:
              ruleMeta?.sideEffects ??
              'Pode exigir reconstrução de cache ou reconfiguração leve do aplicativo.',
            recoveryMode: ruleMeta?.recoveryMode ?? it.recoveryMode,
            recoveryNote:
              ruleMeta?.recoveryNote ??
              'Recuperável pela Quarentena se executada no modo Quarentena; irreversível se excluído permanentemente.',
            itemCount: 1
          });
        }
      }

      riskGroups.push({
        risk: riskLevel,
        itemCount: groupItems.length,
        totalLogicalBytes: groupItems.reduce((acc, it) => acc + it.logicalBytes, 0),
        totalEstimatedReclaimableBytes: groupItems.reduce((acc, it) => acc + it.estimatedReclaimableBytes, 0),
        rules: Array.from(ruleDetailsMap.values()),
        items: groupItems
      });
    }

    const requiresElevatedRiskConfirmation = riskGroups.some(
      (g) => g.risk === 'moderate' || g.risk === 'advanced'
    );

    const plan: DeepCleanExecutionPlan = {
      planId,
      sessionId,
      planDigest,
      createdAt: Date.now(),
      itemCount: targets.length,
      totalLogicalBytes: targets.reduce((acc, t) => acc + t.expectedBytes, 0),
      totalEstimatedReclaimableBytes: targets.reduce((acc, t) => acc + t.expectedReclaimableBytes, 0),
      hasIrreversibleItems: targets.some((t) => t.recoveryMode === 'irreversible-confirm-required'),
      requiresElevatedRiskConfirmation,
      quarantineEligibleCount: targets.length,
      riskGroups,
      items: planItems
    };

    this.plans.set(planId, { plan, targets, executed: false, report: null });
    return {
      ...plan,
      riskGroups: plan.riskGroups.map((g) => ({
        ...g,
        rules: g.rules.map((r) => ({ ...r })),
        items: g.items.map((i) => ({ ...i }))
      })),
      items: plan.items.map((i) => ({ ...i }))
    };
  }

  executePlan(
    planId: string,
    opts: {
      useQuarantine: boolean;
      confirmedIrreversible: boolean;
      confirmedElevatedRisk?: boolean;
      confirmedPlanDigest?: string;
    },
    onFinished?: (report: DeepCleanExecutionReport) => void
  ): DeepCleanExecutionReport {
    const storedPlan = this.validatePlanForExecution(planId, opts);
    storedPlan.executed = true;
    const report = this.initExecutionReport(storedPlan, opts.useQuarantine);
    storedPlan.report = report;
    this.emitExecProgress(report);
    void this.runPlanLoop(storedPlan, opts.useQuarantine, onFinished);
    return { ...report, counts: { ...report.counts }, items: report.items.map((i) => ({ ...i })) };
  }

  async executePlanToCompletion(
    planId: string,
    opts: {
      useQuarantine: boolean;
      confirmedIrreversible: boolean;
      confirmedElevatedRisk?: boolean;
      confirmedPlanDigest?: string;
    }
  ): Promise<DeepCleanExecutionReport> {
    const storedPlan = this.validatePlanForExecution(planId, opts);
    storedPlan.executed = true;
    const report = this.initExecutionReport(storedPlan, opts.useQuarantine);
    storedPlan.report = report;
    await this.runPlanLoop(storedPlan, opts.useQuarantine);
    return { ...report, counts: { ...report.counts }, items: report.items.map((i) => ({ ...i })) };
  }

  stopPlanAfterCurrent(planId: string): DeepCleanExecutionReport | null {
    const storedPlan = this.plans.get(planId);
    if (!storedPlan?.report) return null;
    if (storedPlan.report.running) {
      storedPlan.report.stopAfterCurrent = true;
      this.emitExecProgress(storedPlan.report);
    }
    return {
      ...storedPlan.report,
      counts: { ...storedPlan.report.counts },
      items: storedPlan.report.items.map((i) => ({ ...i }))
    };
  }

  listQuarantine(): DeepCleanQuarantineSummary {
    if (!this.quarantine) {
      return { activeCount: 0, occupiedBytes: 0, items: [] };
    }
    return this.quarantine.listSummary();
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

  private validatePlanForExecution(
    planId: string,
    opts: {
      useQuarantine: boolean;
      confirmedIrreversible: boolean;
      confirmedElevatedRisk?: boolean;
      confirmedPlanDigest?: string;
    }
  ): StoredPlan {
    const storedPlan = this.plans.get(planId);
    if (!storedPlan) {
      throw new Error(`Plano de execução não encontrado: ${planId}`);
    }
    if (storedPlan.executed) {
      throw new Error('Este plano imutável já foi executado. Crie um novo plano a partir de uma varredura atual.');
    }
    if (storedPlan.plan.requiresElevatedRiskConfirmation) {
      if (opts.confirmedElevatedRisk !== true) {
        throw new Error(
          'ELEVATED_RISK_CONFIRMATION_REQUIRED: Este plano contém itens de risco Moderado ou Avançado e exige confirmação adicional explícita.'
        );
      }
      if (!opts.confirmedPlanDigest || opts.confirmedPlanDigest !== storedPlan.plan.planDigest) {
        throw new Error(
          'ELEVATED_RISK_DIGEST_MISMATCH: A confirmação de risco não corresponde ao plano revisado. Revise e confirme o plano atual novamente.'
        );
      }
    }
    if (!opts.useQuarantine && !opts.confirmedIrreversible) {
      throw new Error('Exclusão permanente exige confirmação separada para ação irreversível.');
    }
    if (opts.useQuarantine && !this.quarantine) {
      throw new Error('Serviço de quarentena indisponível neste ambiente.');
    }
    return storedPlan;
  }

  private initExecutionReport(storedPlan: StoredPlan, useQuarantine: boolean): DeepCleanExecutionReport {
    return {
      planId: storedPlan.plan.planId,
      sessionId: storedPlan.plan.sessionId,
      running: true,
      stopAfterCurrent: false,
      useQuarantine,
      startedAt: Date.now(),
      finishedAt: null,
      counts: {
        total: storedPlan.targets.length,
        deleted: 0,
        quarantined: 0,
        skipped: 0,
        failed: 0,
        notStarted: 0
      },
      reclaimedBytes: 0,
      quarantinedBytes: 0,
      items: storedPlan.targets.map((t) => ({
        candidateId: t.candidateId,
        ruleId: t.ruleId,
        fileName: t.fileName,
        relativePath: t.relativePath,
        status: 'queued',
        reclaimedBytes: 0,
        quarantinedBytes: 0,
        quarantineId: null,
        message: null
      }))
    };
  }

  private async runPlanLoop(
    storedPlan: StoredPlan,
    useQuarantine: boolean,
    onFinished?: (report: DeepCleanExecutionReport) => void
  ): Promise<void> {
    const report = storedPlan.report!;
    try {
      const needsVolumeValidation = storedPlan.targets.some((t) => Boolean(t.expectedVolumeId));
      let liveById: Map<string, DeepCleanVolumeInfo> | null = null;
      let liveByLetter: Map<string, DeepCleanVolumeInfo> | null = null;

      if (needsVolumeValidation) {
        try {
          const liveVolumes = await this.volumeProvider();
          liveById = new Map(liveVolumes.map((v) => [v.volumeId, v]));
          liveByLetter = new Map(liveVolumes.map((v) => [v.letter.toUpperCase(), v]));
        } catch {
          liveById = new Map();
          liveByLetter = new Map();
        }
      }

      for (let i = 0; i < storedPlan.targets.length; i += 1) {
        const target = storedPlan.targets[i]!;
        if (report.stopAfterCurrent) {
          report.items[i] = {
            ...report.items[i]!,
            status: 'not-started',
            message: 'Interrompido pelo usuário após a unidade anterior.'
          };
          report.counts.notStarted += 1;
          this.emitExecProgress(report);
          continue;
        }

        report.items[i] = { ...report.items[i]!, status: 'processing', message: 'Revalidando e processando…' };
        this.emitExecProgress(report);

        // Revalidação de identidade de volume: trata volume removido, indisponível, sem permissão ou letra reaproveitada
        if (target.expectedVolumeId && liveById && liveByLetter) {
          const expectedLetter = target.expectedVolumeLetter?.toUpperCase() ?? '';
          const liveAtLetter = expectedLetter ? liveByLetter.get(expectedLetter) : undefined;
          const liveByExpectedId = liveById.get(target.expectedVolumeId);

          if (liveAtLetter && liveAtLetter.volumeId !== target.expectedVolumeId) {
            report.items[i] = {
              candidateId: target.candidateId,
              ruleId: target.ruleId,
              fileName: target.fileName,
              relativePath: target.relativePath,
              status: 'skipped-changed',
              reclaimedBytes: 0,
              quarantinedBytes: 0,
              quarantineId: null,
              message: `Volume na letra ${expectedLetter} foi substituído por outro disco (letra reaproveitada); item ignorado por segurança.`
            };
            report.counts.skipped += 1;
            this.emitExecProgress(report);
            continue;
          }

          if (!liveByExpectedId) {
            report.items[i] = {
              candidateId: target.candidateId,
              ruleId: target.ruleId,
              fileName: target.fileName,
              relativePath: target.relativePath,
              status: 'skipped-changed',
              reclaimedBytes: 0,
              quarantinedBytes: 0,
              quarantineId: null,
              message: `Volume original (${expectedLetter || target.expectedVolumeId}) desconectado ou indisponível; item ignorado por segurança.`
            };
            report.counts.skipped += 1;
            this.emitExecProgress(report);
            continue;
          }

          if (!liveByExpectedId.accessible) {
            report.items[i] = {
              candidateId: target.candidateId,
              ruleId: target.ruleId,
              fileName: target.fileName,
              relativePath: target.relativePath,
              status: 'skipped-in-use',
              reclaimedBytes: 0,
              quarantinedBytes: 0,
              quarantineId: null,
              message: `Volume (${expectedLetter || target.expectedVolumeId}) sem permissão ou indisponível no momento da execução; item ignorado.`
            };
            report.counts.skipped += 1;
            this.emitExecProgress(report);
            continue;
          }
        }

        const res = await executeFrozenTarget(storedPlan.plan.planId, target, {
          useQuarantine,
          quarantine: this.quarantine,
          fsOps: this.execFsOps
        });

        report.items[i] = res;
        report.reclaimedBytes += res.reclaimedBytes;
        report.quarantinedBytes += res.quarantinedBytes;
        if (res.status === 'deleted') report.counts.deleted += 1;
        else if (res.status === 'quarantined') report.counts.quarantined += 1;
        else if (res.status === 'failed') report.counts.failed += 1;
        else report.counts.skipped += 1;

        this.emitExecProgress(report);
      }
    } finally {
      report.running = false;
      report.finishedAt = Date.now();
      this.emitExecProgress(report);
      onFinished?.({ ...report, counts: { ...report.counts }, items: report.items.map((i) => ({ ...i })) });
    }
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
    if (!stored) return null;
    return cloneSession(stored.session);
  }

  getPage(req: DeepCleanScanPageRequest): DeepCleanScanPageResult {
    const stored = this.sessions.get(req.sessionId);
    const offset = Math.max(0, req.offset ?? 0);
    const limit = Math.min(200, Math.max(1, req.limit ?? 50));
    if (!stored) {
      return { sessionId: req.sessionId, total: 0, offset, limit, items: [] };
    }

    const categorySet =
      req.categories && req.categories.length > 0
        ? new Set(req.categories)
        : req.category
          ? new Set([req.category])
          : null;
    const q = req.search?.trim().toLowerCase() ?? '';
    const filtered = stored.candidates.filter((c) => {
      if (categorySet && !categorySet.has(c.category)) return false;
      if (req.ruleId && c.ruleId !== req.ruleId && !c.matchedRuleIds.includes(req.ruleId)) return false;
      if (req.risk && c.risk !== req.risk) return false;
      if (q && !`${c.fileName} ${c.relativePath} ${c.ruleId} ${c.reason}`.toLowerCase().includes(q)) return false;
      return true;
    });

    const sorted = sortDeepCleanCandidates(
      filtered,
      req.sortBy ?? 'size',
      req.sortDirection ?? 'desc'
    );

    return {
      sessionId: req.sessionId,
      total: sorted.length,
      offset,
      limit,
      items: sorted.slice(offset, offset + limit).map((i) => ({ ...i }))
    };
  }

  /**
   * Retorna os IDs de todos os itens SEGUROS e elegíveis do resultado atual da sessão
   * (opcionalmente restrito às categorias informadas). Moderados, avançados e protegidos
   * ficam fora da seleção em massa.
   */
  getEligibleSafeIds(req: DeepCleanEligibleIdsRequest): DeepCleanEligibleIdsResult {
    const stored = this.sessions.get(req.sessionId);
    if (!stored) {
      return {
        sessionId: req.sessionId,
        candidateIds: [],
        totalCount: 0,
        totalEstimatedReclaimableBytes: 0
      };
    }

    const categorySet =
      req.categories && req.categories.length > 0 ? new Set(req.categories) : null;
    const candidateIds: string[] = [];
    let totalEstimatedReclaimableBytes = 0;

    for (const c of stored.candidates) {
      if (c.risk !== 'safe') continue;
      if (categorySet && !categorySet.has(c.category)) continue;
      const meta = stored.candidateMetaById.get(c.candidateId);
      if (!meta) continue;
      if (isForbiddenRootPath(meta.candidate.fullPath) || isForbiddenRootPath(meta.rootAbs)) continue;
      candidateIds.push(c.candidateId);
      totalEstimatedReclaimableBytes += c.estimatedReclaimableBytes;
    }

    return {
      sessionId: req.sessionId,
      candidateIds,
      totalCount: candidateIds.length,
      totalEstimatedReclaimableBytes
    };
  }

  /**
   * Resume a seleção atual por IDs estáveis em toda a sessão, inclusive calculando
   * quantos itens selecionados estão ocultos pelos filtros ativos na tela.
   */
  summarizeSelection(req: DeepCleanSelectionSummaryRequest): DeepCleanSelectionSummary {
    const empty: DeepCleanSelectionSummary = {
      sessionId: req.sessionId,
      selectedCount: 0,
      selectedEstimatedReclaimableBytes: 0,
      selectedLogicalBytes: 0,
      visibleSelectedCount: 0,
      hiddenSelectedCount: 0,
      byRisk: { safe: 0, moderate: 0, advanced: 0 }
    };

    const stored = this.sessions.get(req.sessionId);
    if (!stored || req.candidateIds.length === 0) return empty;

    const categorySet =
      req.visibleCategories && req.visibleCategories.length > 0
        ? new Set(req.visibleCategories)
        : null;
    const q = req.visibleSearch?.trim().toLowerCase() ?? '';

    const seen = new Set<string>();
    for (const cid of req.candidateIds) {
      if (seen.has(cid)) continue;
      seen.add(cid);
      const meta = stored.candidateMetaById.get(cid);
      if (!meta) continue;
      const c = meta.candidate;
      if (c.risk === 'protected') continue;

      empty.selectedCount += 1;
      empty.selectedEstimatedReclaimableBytes += c.estimatedReclaimableBytes;
      empty.selectedLogicalBytes += c.logicalBytes;
      if (c.risk === 'safe') empty.byRisk.safe += 1;
      else if (c.risk === 'moderate') empty.byRisk.moderate += 1;
      else if (c.risk === 'advanced') empty.byRisk.advanced += 1;

      const matchesCategory = !categorySet || categorySet.has(c.category);
      const matchesRisk = !req.visibleRisk || c.risk === req.visibleRisk;
      const matchesSearch =
        !q || `${c.fileName} ${c.relativePath} ${c.ruleId} ${c.reason}`.toLowerCase().includes(q);

      if (matchesCategory && matchesRisk && matchesSearch) {
        empty.visibleSelectedCount += 1;
      }
    }

    empty.hiddenSelectedCount = Math.max(0, empty.selectedCount - empty.visibleSelectedCount);
    return empty;
  }

  /**
   * Gera texto JSON sanitizado da prévia, ocultando nome de usuário, %USERPROFILE% e hostname.
   */
  formatSanitizedExport(sessionId: string): { json: string; candidateCount: number } {
    const stored = this.sessions.get(sessionId);
    if (!stored) {
      throw new Error(`Sessão de varredura não encontrada: ${sessionId}`);
    }

    const env = this.envProvider();
    const userProfile = env.USERPROFILE || '';
    const userName = os.userInfo().username || '';
    const hostName = os.hostname() || '';

    const sanitizePath = (raw: string): string => {
      let out = raw;
      if (userProfile) {
        out = out.replace(new RegExp(escapeRegex(userProfile), 'gi'), '%USERPROFILE%');
      }
      if (userName && userName.length >= 3) {
        out = out.replace(new RegExp(`\\\\Users\\\\${escapeRegex(userName)}(?=\\\\|$)`, 'gi'), '\\Users\\<USER>');
      }
      if (hostName && hostName.length >= 3) {
        out = out.replace(new RegExp(escapeRegex(hostName), 'gi'), '<HOST>');
      }
      return out;
    };

    const payload = {
      format: 'coreshift-deep-clean-preview-v1',
      exportedAt: new Date().toISOString(),
      sanitized: true,
      session: {
        ...stored.session,
        warnings: stored.session.warnings.map(sanitizePath)
      },
      candidates: stored.candidates.slice(0, 5000).map((c) => ({
        candidateId: c.candidateId,
        ruleId: c.ruleId,
        matchedRuleIds: c.matchedRuleIds,
        category: c.category,
        risk: c.risk,
        relativePath: c.relativePath,
        sanitizedPath: sanitizePath(c.fullPath),
        logicalBytes: c.logicalBytes,
        estimatedReclaimableBytes: c.estimatedReclaimableBytes,
        isHardLinkDuplicate: c.isHardLinkDuplicate,
        recoveryMode: c.recoveryMode
      }))
    };

    return {
      json: JSON.stringify(payload, null, 2),
      candidateCount: stored.candidates.length
    };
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

  private async checkDetectConditions(rule: DeepCleanRule, env: PathEnvMap): Promise<boolean> {
    if (rule.detectConditions.length === 0) return true;
    for (const cond of rule.detectConditions) {
      const expanded = expandAuthorizedPath(cond, env);
      if (!expanded) continue;
      try {
        await access(toExtendedWindowsPath(expanded));
        return true;
      } catch {
        // tenta próxima condição (OR)
      }
    }
    return false;
  }

  private async runScanLoop(
    stored: StoredSession,
    rules: readonly DeepCleanRule[],
    requestedVolumeIds?: readonly string[]
  ): Promise<void> {
    const { session, candidates, abortController } = stored;
    const env = this.envProvider();
    const seenPaths = new Map<string, DeepCleanCandidate>();
    const seenInodes = new Set<string>();
    const catMap = new Map<DeepCleanCategoryId, DeepCleanCategorySummary>();
    let lastEmit = Date.now();
    let hadPartialAccess = false;
    let rulesOutsideSelectedVolumes = 0;

    const getCatSummary = (cat: DeepCleanCategoryId): DeepCleanCategorySummary => {
      let s = catMap.get(cat);
      if (!s) {
        s = {
          category: cat,
          candidateCount: 0,
          logicalBytes: 0,
          estimatedReclaimableBytes: 0,
          inaccessibleCount: 0,
          reparseSkippedCount: 0,
          ruleIds: []
        };
        catMap.set(cat, s);
      }
      return s;
    };

    try {
      // Resolve volumes disponíveis e aplica escopo de discos quando volumeIds é informado
      let allowedVolumeByLetter: Map<string, DeepCleanVolumeInfo> | null = null;
      const allVolumeByLetter = new Map<string, DeepCleanVolumeInfo>();

      if (requestedVolumeIds && requestedVolumeIds.length > 0) {
        const liveVolumes = await this.volumeProvider();
        const liveById = new Map(liveVolumes.map((v) => [v.volumeId, v]));
        for (const v of liveVolumes) {
          allVolumeByLetter.set(v.letter.toUpperCase(), v);
        }

        allowedVolumeByLetter = new Map();
        const resolvedIds: string[] = [];
        const resolvedLetters: string[] = [];

        for (const reqId of new Set(requestedVolumeIds)) {
          const vol = liveById.get(reqId);
          if (!vol) {
            session.warnings.push(
              `Volume "${reqId}" desconectado ou indisponível no momento da varredura; ignorado.`
            );
            hadPartialAccess = true;
            continue;
          }
          if (!vol.accessible) {
            session.warnings.push(
              `Volume ${vol.letter} inacessível (${vol.statusNote ?? 'sem permissão'}); ignorado.`
            );
            hadPartialAccess = true;
            continue;
          }
          allowedVolumeByLetter.set(vol.letter.toUpperCase(), vol);
          resolvedIds.push(vol.volumeId);
          resolvedLetters.push(vol.letter.toUpperCase());
        }

        session.selectedVolumeIds = resolvedIds;
        session.selectedVolumeLetters = resolvedLetters;

        if (allowedVolumeByLetter.size === 0) {
          session.warnings.push('Nenhum dos volumes selecionados está acessível para varredura.');
        }
      }

      for (const rule of rules) {
        if (abortController.signal.aborted) break;
        if (rule.risk === 'protected') continue;

        session.currentCategory = rule.category;
        session.currentRuleId = rule.id;

        const detected = await this.checkDetectConditions(rule, env);
        if (!detected) continue;

        let ruleHadRootInSelectedVolume = false;
        let ruleHadRootOutsideSelectedVolume = false;

        for (const rootTemplate of rule.allowedRoots) {
          if (abortController.signal.aborted) break;
          const expandedRoot = expandAuthorizedPath(rootTemplate, env);
          if (!expandedRoot) {
            session.warnings.push(`Regra ${rule.id}: raiz "${rootTemplate}" não pôde ser resolvida ou foi bloqueada.`);
            hadPartialAccess = true;
            continue;
          }

          const rootLetter = extractDriveLetterFromPath(expandedRoot);
          if (allowedVolumeByLetter) {
            if (!rootLetter || !allowedVolumeByLetter.has(rootLetter)) {
              ruleHadRootOutsideSelectedVolume = true;
              continue;
            }
          }
          ruleHadRootInSelectedVolume = true;

          const catSummary = getCatSummary(rule.category);
          if (!catSummary.ruleIds.includes(rule.id)) {
            catSummary.ruleIds.push(rule.id);
          }

          const matchedVolume = rootLetter
            ? (allowedVolumeByLetter?.get(rootLetter) ?? allVolumeByLetter.get(rootLetter))
            : undefined;

          const res = await enumerateRuleRoot(
            expandedRoot,
            rule,
            abortController.signal,
            () => {
              const now = Date.now();
              if (now - lastEmit >= PROGRESS_THROTTLE_MS) {
                lastEmit = now;
                session.durationMs = now - session.startedAt;
                session.categories = Array.from(catMap.values());
                this.emitProgress(session);
              }
            },
            this.fsAdapter
          );

          session.scannedFiles += res.scannedFiles;
          session.inaccessibleCount += res.inaccessibleCount;
          session.reparseSkippedCount += res.reparseSkippedCount;
          catSummary.inaccessibleCount += res.inaccessibleCount;
          catSummary.reparseSkippedCount += res.reparseSkippedCount;

          if (res.rootInaccessible || res.inaccessibleCount > 0) {
            hadPartialAccess = true;
            if (res.rootInaccessible && rule.requiresAdmin) {
              session.warnings.push(
                `${rule.name}: acesso negado (execute como Administrador para varredura completa).`
              );
            }
          }

          for (const f of res.files) {
            const canonicalKey = f.fullPath.toLowerCase();
            const existing = seenPaths.get(canonicalKey);
            if (existing) {
              if (!existing.matchedRuleIds.includes(rule.id)) {
                existing.matchedRuleIds.push(rule.id);
              }
              session.overlapDedupedCount += 1;
              continue;
            }

            let isHardLinkDuplicate = false;
            if (f.nlink > 1n && f.ino > 0n) {
              const inodeKey = `${f.dev.toString()}:${f.ino.toString()}`;
              if (seenInodes.has(inodeKey)) {
                isHardLinkDuplicate = true;
                session.hardLinkDedupedCount += 1;
              } else {
                seenInodes.add(inodeKey);
              }
            }

            const estimatedReclaimableBytes = isHardLinkDuplicate ? 0 : f.logicalBytes;
            const candidate: DeepCleanCandidate = {
              candidateId: `cand-${randomUUID()}`,
              ruleId: rule.id,
              matchedRuleIds: [rule.id],
              category: rule.category,
              risk: rule.risk,
              relativePath: f.relativePath,
              fullPath: f.fullPath,
              fileName: f.fileName,
              logicalBytes: f.logicalBytes,
              estimatedReclaimableBytes,
              allocatedBytes: null,
              isHardLinkDuplicate,
              mtimeMs: f.mtimeMs,
              reason: rule.description,
              recoveryMode: rule.recoveryMode,
              volumeId: matchedVolume?.volumeId,
              volumeLetter: matchedVolume?.letter ?? rootLetter ?? undefined
            };

            seenPaths.set(canonicalKey, candidate);
            candidates.push(candidate);
            stored.candidateMetaById.set(candidate.candidateId, {
              candidate,
              rootAbs: expandedRoot,
              dev: f.dev,
              ino: f.ino
            });
            session.matchedCandidates += 1;
            session.totalLogicalBytes += f.logicalBytes;
            session.totalEstimatedReclaimableBytes += estimatedReclaimableBytes;

            catSummary.candidateCount += 1;
            catSummary.logicalBytes += f.logicalBytes;
            catSummary.estimatedReclaimableBytes += estimatedReclaimableBytes;
          }

          if (res.cancelled) break;
        }

        if (!ruleHadRootInSelectedVolume && ruleHadRootOutsideSelectedVolume) {
          rulesOutsideSelectedVolumes += 1;
        }
      }

      session.rulesOutsideSelectedVolumes = rulesOutsideSelectedVolumes;
      if (rulesOutsideSelectedVolumes > 0 && session.selectedVolumeLetters?.length) {
        session.warnings.push(
          `${rulesOutsideSelectedVolumes} regra(s) têm raízes vinculadas ao volume do sistema ou perfil em outro disco e não foram executadas nos volumes selecionados (${session.selectedVolumeLetters.join(', ')}).`
        );
      }

      session.currentCategory = null;
      session.currentRuleId = null;
      session.categories = Array.from(catMap.values());
      session.finishedAt = Date.now();
      session.durationMs = session.finishedAt - session.startedAt;
      session.status = abortController.signal.aborted
        ? 'cancelled'
        : hadPartialAccess
          ? 'partial'
          : 'completed';

      this.logger?.info(
        'deep-clean',
        `Varredura ${session.status} (${session.sessionId}): ${session.matchedCandidates} candidatos, ${session.totalEstimatedReclaimableBytes} bytes estimados em ${session.durationMs}ms`
      );
    } catch (err) {
      session.status = 'failed';
      session.finishedAt = Date.now();
      session.durationMs = session.finishedAt - session.startedAt;
      session.warnings.push(err instanceof Error ? err.message : String(err));
      this.logger?.error('deep-clean', `Erro na varredura ${session.sessionId}`, { error: String(err) });
    } finally {
      this.emitProgress(session);
    }
  }
}

function cloneSession(s: DeepCleanScanSession): DeepCleanScanSession {
  return {
    ...s,
    warnings: [...s.warnings],
    categories: s.categories.map((c) => ({ ...c, ruleIds: [...c.ruleIds] }))
  };
}

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
