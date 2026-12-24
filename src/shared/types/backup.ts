import type { RegistryChangeSpec, RegistryReadResult } from './optimization';

/**
 * Tipos do módulo obrigatório de Backup, Snapshots e Restauração (v0.2.0).
 * Armazena o estado exato anterior (existência, tipo e valor) para reversão confiável
 * individual ou em lote, com integridade verificada via SHA-256.
 */

export interface SnapshotChangeRecord {
  change: RegistryChangeSpec;
  before: RegistryReadResult;
  afterExpected: RegistryChangeSpec['target'];
  revertStrategy: 'restore-value' | 'delete-value';
}

export interface SnapshotOptimizationEntry {
  optimizationId: string;
  optimizationName: string;
  changes: SnapshotChangeRecord[];
  revertedAt: number | null;
}

export interface BackupSnapshotPayload {
  schemaVersion: 1;
  createdAt: number;
  label: string;
  sourceProfile: string | null;
  imported?: boolean;
  entries: SnapshotOptimizationEntry[];
}

export interface BackupSnapshotSummary {
  id: string;
  createdAt: number;
  label: string;
  sourceProfile: string | null;
  optimizationCount: number;
  revertedCount: number;
  sha256: string;
  integrityOk: boolean;
}

export interface BackupSnapshotRecord extends BackupSnapshotSummary {
  payload: BackupSnapshotPayload;
}

export type SnapshotDriftStatus =
  | 'matches-applied'
  | 'matches-original'
  | 'reverted-matches-original'
  | 'reverted-reapplied'
  | 'externally-modified'
  | 'read-error';

export interface SnapshotDriftItem {
  optimizationId: string;
  optimizationName: string;
  keyPath: string;
  beforeValue: string;
  appliedValue: string;
  currentValue: string;
  status: SnapshotDriftStatus;
  revertedAt?: number | null;
  readErrorDetail?: string;
}

export interface SnapshotComparisonReport {
  snapshotId: string;
  checkedAt: number;
  items: SnapshotDriftItem[];
  counts: {
    matchesApplied: number;
    matchesOriginal: number;
    revertedMatchesOriginal?: number;
    revertedReapplied?: number;
    externallyModified: number;
    readError: number;
  };
}

export interface ApplyItemTechnicalDetails {
  keyPath: string;
  expectedValue: string;
  readValue: string;
  rawError?: string;
}

export interface ApplyItemResult {
  optimizationId: string;
  optimizationName: string;
  status: 'applied' | 'skipped' | 'failed' | 'rolled-back';
  reason?: string;
  technicalDetails?: ApplyItemTechnicalDetails;
  verified: boolean;
}

export interface ApplyExecutionReport {
  snapshotId: string | null;
  executedAt: number;
  items: ApplyItemResult[];
  summary: {
    applied: number;
    skipped: number;
    failed: number;
    rolledBack: number;
  };
}

export interface RevertExecutionReport {
  snapshotId: string;
  executedAt: number;
  items: Array<{
    optimizationId: string;
    optimizationName: string;
    status: 'reverted' | 'already-reverted' | 'failed';
    verified: boolean;
    reason?: string;
  }>;
  summary: {
    reverted: number;
    skipped: number;
    failed: number;
  };
}

export interface OptimizationProfile {
  id: 'balanced' | 'gaming' | 'productivity' | 'power-saver' | 'custom';
  name: string;
  description: string;
  optimizationIds: string[];
}
