import type { DebloatScope } from './management';

export type DebloatRestorationClass = 'local' | 'internet' | 'manual';

export type DebloatRestorationRecipeKind =
  | 'dism-enable-feature'
  | 'appx-register-manifest'
  | 'winget-msstore'
  | 'dism-add-capability'
  | 'manual-guide';

export interface DebloatRestorationRecipe {
  kind: DebloatRestorationRecipeKind;
  restorationClass: DebloatRestorationClass;
  summary: string;
  commandPreview: string | null;
  requiresAdmin: boolean;
  requiresInternet: boolean;
  featureName?: string;
  capabilityName?: string;
  manifestPath?: string;
  msStoreId?: string;
  msStoreEvidence?: string;
  manualGuide?: string;
}

export type DebloatSnapshotTrigger = 'single' | 'batch' | 'elevated';

export interface DebloatSnapshotItem {
  id: string;
  scope: DebloatScope;
  systemIdentifier: string;
  targetId: string;
  displayName: string;
  publisher: string | null;
  version: string | null;
  stateBefore: string;
  packageFullName: string | null;
  packageFamilyName: string | null;
  installLocation: string | null;
  isProvisionedOrOtherUser: boolean;
  featureState: string | null;
  payloadPresentOnDisk: boolean | null;
  capabilityState: string | null;
  restorationClass: DebloatRestorationClass;
  restorationRecipe: DebloatRestorationRecipe;
  restoredAt: number | null;
  restoreNote: string | null;
}

export interface DebloatSnapshotPayload {
  schemaVersion: 1;
  createdAt: number;
  label: string;
  trigger: DebloatSnapshotTrigger;
  items: DebloatSnapshotItem[];
}

export interface DebloatSnapshotSummary {
  id: string;
  createdAt: number;
  label: string;
  trigger: DebloatSnapshotTrigger;
  itemCount: number;
  restoredCount: number;
  sha256: string;
  integrityOk: boolean;
}

export interface DebloatSnapshotRecord extends DebloatSnapshotSummary {
  payload: DebloatSnapshotPayload;
}
