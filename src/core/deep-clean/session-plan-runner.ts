import { createHash, randomUUID } from 'node:crypto';
import { isConfirmedInternalBusType } from '@core/security/volume-safety';
import type {
  DeepCleanExecutionPlan,
  DeepCleanExecutionReport,
  DeepCleanPlanItem,
  DeepCleanPlanRiskGroup,
  DeepCleanPlanRiskRuleDetail,
  DeepCleanRule,
  DeepCleanVolumeInfo
} from '@shared/types/deep-clean';
import { isForbiddenRootPath } from './path-expander';
import {
  executeFrozenTarget,
  type ExecutionFsOps,
  type FrozenPlanTarget
} from './plan-executor';
import type { QuarantineManager } from './quarantine-manager';
import type { DeepCleanVolumeProvider } from './volume-provider';
import { cloneExecutionReport, type StoredPlan, type StoredSession } from './session-types';

export interface ExecutePlanOptions {
  useQuarantine: boolean;
  confirmedIrreversible: boolean;
  confirmedElevatedRisk?: boolean;
  confirmedPlanDigest?: string;
}

export function buildExecutionPlan(
  stored: StoredSession,
  candidateIds: readonly string[],
  allRules: readonly DeepCleanRule[]
): { storedPlan: StoredPlan; publicPlan: DeepCleanExecutionPlan } {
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
  const sessionId = stored.session.sessionId;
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

  const canonicalLines = [...targets]
    .sort((a, b) => a.candidateId.localeCompare(b.candidateId))
    .map((t) => `${t.candidateId}|${t.ruleId}|${t.risk}|${t.expectedBytes}|${t.expectedMtimeMs}`);
  const planDigest = createHash('sha256')
    .update(`${planId}\n${sessionId}\n${canonicalLines.join('\n')}`)
    .digest('hex');

  const allRulesMap = new Map<string, DeepCleanRule>();
  for (const r of allRules) allRulesMap.set(r.id, r);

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

  const storedPlan: StoredPlan = { plan, targets, executed: false, report: null };
  const publicPlan: DeepCleanExecutionPlan = {
    ...plan,
    riskGroups: plan.riskGroups.map((g) => ({
      ...g,
      rules: g.rules.map((r) => ({ ...r })),
      items: g.items.map((i) => ({ ...i }))
    })),
    items: plan.items.map((i) => ({ ...i }))
  };

  return { storedPlan, publicPlan };
}

export function validateStoredPlanForExecution(
  storedPlan: StoredPlan | undefined,
  planId: string,
  opts: ExecutePlanOptions,
  quarantineAvailable: boolean
): StoredPlan {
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
  if (opts.useQuarantine && !quarantineAvailable) {
    throw new Error('Serviço de quarentena indisponível neste ambiente.');
  }
  return storedPlan;
}

export function initPlanExecutionReport(storedPlan: StoredPlan, useQuarantine: boolean): DeepCleanExecutionReport {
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

export async function runPlanExecutionLoop(params: {
  storedPlan: StoredPlan;
  useQuarantine: boolean;
  volumeProvider: DeepCleanVolumeProvider;
  quarantine?: QuarantineManager;
  execFsOps: ExecutionFsOps;
  emitExecProgress: (report: DeepCleanExecutionReport) => void;
  onFinished?: (report: DeepCleanExecutionReport) => void;
}): Promise<void> {
  const { storedPlan, useQuarantine, volumeProvider, quarantine, execFsOps, emitExecProgress, onFinished } = params;
  const report = storedPlan.report!;
  try {
    const needsVolumeValidation = storedPlan.targets.some((t) => Boolean(t.expectedVolumeId));
    let liveById: Map<string, DeepCleanVolumeInfo> | null = null;
    let liveByLetter: Map<string, DeepCleanVolumeInfo> | null = null;

    if (needsVolumeValidation) {
      try {
        const liveVolumes = await volumeProvider();
        liveById = new Map(liveVolumes.map((v) => [v.volumeId, v]));
        liveByLetter = new Map(liveVolumes.map((v) => [v.letter.toUpperCase(), v]));
      } catch {
        liveById = new Map();
        liveByLetter = new Map();
      }
    }

    const EXEC_PROGRESS_THROTTLE_MS = 250;
    let lastProgressEmitAt = 0;

    const emitThrottledProgress = (force = false): void => {
      const now = Date.now();
      if (!force && now - lastProgressEmitAt < EXEC_PROGRESS_THROTTLE_MS) return;
      lastProgressEmitAt = now;
      if (report.items.length > 100 && report.running) {
        const recent = report.items.slice(Math.max(0, report.items.length - 50));
        emitExecProgress({ ...report, items: recent });
      } else {
        emitExecProgress(report);
      }
    };

    emitThrottledProgress(true);

    for (let i = 0; i < storedPlan.targets.length; i += 1) {
      const target = storedPlan.targets[i]!;
      if (report.stopAfterCurrent) {
        report.items[i] = {
          ...report.items[i]!,
          status: 'not-started',
          message: 'Interrompido pelo usuário após a unidade anterior.'
        };
        report.counts.notStarted += 1;
        emitThrottledProgress();
        continue;
      }

      report.items[i] = { ...report.items[i]!, status: 'processing', message: 'Revalidando e processando…' };
      emitThrottledProgress();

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
          emitThrottledProgress();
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
          emitThrottledProgress();
          continue;
        }

        const isTempTarget =
          target.category === 'windows-temp' || /temp/i.test(target.ruleId);
        if (
          isTempTarget &&
          (liveByExpectedId.isExternal ||
            liveByExpectedId.driveType === 'removable' ||
            (liveByExpectedId.busType && !isConfirmedInternalBusType(liveByExpectedId.busType)))
        ) {
          report.items[i] = {
            candidateId: target.candidateId,
            ruleId: target.ruleId,
            fileName: target.fileName,
            relativePath: target.relativePath,
            status: 'skipped-changed',
            reclaimedBytes: 0,
            quarantinedBytes: 0,
            quarantineId: null,
            message: `Volume (${expectedLetter || target.expectedVolumeId}) identificado como externo/não confirmado no momento da execução; item ignorado por segurança.`
          };
          report.counts.skipped += 1;
          emitThrottledProgress();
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
          emitThrottledProgress();
          continue;
        }
      }

      const res = await executeFrozenTarget(storedPlan.plan.planId, target, {
        useQuarantine,
        quarantine,
        fsOps: execFsOps
      });

      report.items[i] = res;
      report.reclaimedBytes += res.reclaimedBytes;
      report.quarantinedBytes += res.quarantinedBytes;
      if (res.status === 'deleted') report.counts.deleted += 1;
      else if (res.status === 'quarantined') report.counts.quarantined += 1;
      else if (res.status === 'failed') report.counts.failed += 1;
      else report.counts.skipped += 1;

      emitThrottledProgress();
    }
  } finally {
    report.running = false;
    report.finishedAt = Date.now();
    emitExecProgress(report);
    onFinished?.(cloneExecutionReport(report));
  }
}
