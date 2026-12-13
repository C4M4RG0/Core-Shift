import type {
  DeepCleanCandidate,
  DeepCleanExecutionPlan,
  DeepCleanExecutionReport,
  DeepCleanScanSession
} from '@shared/types/deep-clean';
import type { FrozenPlanTarget } from './plan-executor';

export interface StoredCandidateMeta {
  candidate: DeepCleanCandidate;
  rootAbs: string;
  dev: bigint;
  ino: bigint;
}

export interface StoredSession {
  session: DeepCleanScanSession;
  candidates: DeepCleanCandidate[];
  candidateMetaById: Map<string, StoredCandidateMeta>;
  abortController: AbortController;
}

export interface StoredPlan {
  plan: DeepCleanExecutionPlan;
  targets: FrozenPlanTarget[];
  executed: boolean;
  report: DeepCleanExecutionReport | null;
}

export function cloneSession(s: DeepCleanScanSession): DeepCleanScanSession {
  return {
    ...s,
    warnings: [...s.warnings],
    categories: s.categories.map((c) => ({ ...c, ruleIds: [...c.ruleIds] }))
  };
}

export function cloneExecutionReport(report: DeepCleanExecutionReport): DeepCleanExecutionReport {
  return {
    ...report,
    counts: { ...report.counts },
    items: report.items.map((i) => ({ ...i }))
  };
}

export function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
