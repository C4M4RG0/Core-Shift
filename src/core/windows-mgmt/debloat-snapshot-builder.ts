import type { AppLogger } from '@core/storage/logger';
import type {
  DebloatElevatedScope,
  DebloatInventoryItem,
  DebloatSnapshotItem
} from '@shared/types/management';
import { buildReinstallGuide } from './apps-metadata';
import {
  matchDebloatCatalogByAppx,
  matchDebloatCatalogByCapability,
  matchDebloatCatalogByOptionalFeature,
  resolveCatalogMsStoreEntry
} from './debloat-catalog';
import { classifyDebloatRestoration, type DebloatSnapshotService } from './debloat-snapshot-service';

export function buildSnapshotItemForAppxUser(
  inventoryByKey: ReadonlyMap<string, DebloatInventoryItem>,
  name: string,
  packageFullName: string,
  displayName?: string
): DebloatSnapshotItem {
  const cached =
    inventoryByKey.get(`appx-user:${packageFullName.toLowerCase()}`) ??
    inventoryByKey.get(`appx-user:${name.toLowerCase()}`);
  const catalogMatch = matchDebloatCatalogByAppx(name);
  const reinstallGuide =
    cached?.reinstallGuide ?? catalogMatch?.reinstallHint ?? buildReinstallGuide('store-appx', null, null, null);
  const installLocation = cached?.installLocation ?? null;
  const isProvisionedOrOtherUser = Boolean(cached?.isProvisionedOrOtherUser);
  const storeEntry = resolveCatalogMsStoreEntry(catalogMatch, name);
  const restorationRecipe =
    cached?.restorationRecipe ??
    classifyDebloatRestoration({
      scope: 'appx-user',
      systemIdentifier: name,
      installLocation,
      isProvisionedOrOtherUser,
      msStoreId: storeEntry?.msStoreId,
      msStoreEvidence: storeEntry?.evidence,
      deprecatedInModernWin11: catalogMatch?.deprecatedInModernWin11,
      reinstallGuide
    });

  return {
    id: `appx-user:${packageFullName}`,
    scope: 'appx-user',
    systemIdentifier: name,
    targetId: packageFullName,
    displayName: displayName ?? cached?.displayName ?? catalogMatch?.label ?? name,
    publisher: cached?.publisher ?? null,
    version: cached?.version ?? null,
    stateBefore: 'Installed',
    packageFullName,
    packageFamilyName: cached?.packageFamilyName ?? null,
    installLocation,
    isProvisionedOrOtherUser,
    featureState: null,
    payloadPresentOnDisk: null,
    capabilityState: null,
    restorationClass: restorationRecipe.restorationClass,
    restorationRecipe,
    restoredAt: null,
    restoreNote: null
  };
}

export function buildSnapshotItemForElevated(
  inventoryByKey: ReadonlyMap<string, DebloatInventoryItem>,
  scope: DebloatElevatedScope,
  name: string,
  targetId: string
): DebloatSnapshotItem {
  const cached =
    inventoryByKey.get(`${scope}:${targetId.toLowerCase()}`) ??
    inventoryByKey.get(`${scope}:${name.toLowerCase()}`);

  if (scope === 'appx-provisioned') {
    const cat = matchDebloatCatalogByAppx(name);
    const reinstallGuide = cached?.reinstallGuide ?? cat?.reinstallHint ?? buildReinstallGuide('store-appx', null, null, null);
    const storeEntry = resolveCatalogMsStoreEntry(cat, name);
    const restorationRecipe =
      cached?.restorationRecipe ??
      classifyDebloatRestoration({
        scope: 'appx-provisioned',
        systemIdentifier: name,
        msStoreId: storeEntry?.msStoreId,
        msStoreEvidence: storeEntry?.evidence,
        deprecatedInModernWin11: cat?.deprecatedInModernWin11,
        reinstallGuide
      });

    return {
      id: `appx-provisioned:${targetId}`,
      scope: 'appx-provisioned',
      systemIdentifier: name,
      targetId,
      displayName: cached?.displayName ?? cat?.label ?? name,
      publisher: cached?.publisher ?? null,
      version: cached?.version ?? null,
      stateBefore: 'Provisioned',
      packageFullName: targetId,
      packageFamilyName: cached?.packageFamilyName ?? null,
      installLocation: null,
      isProvisionedOrOtherUser: true,
      featureState: null,
      payloadPresentOnDisk: null,
      capabilityState: null,
      restorationClass: restorationRecipe.restorationClass,
      restorationRecipe,
      restoredAt: null,
      restoreNote: null
    };
  }

  if (scope === 'optional-feature') {
    const cat = matchDebloatCatalogByOptionalFeature(targetId);
    const reinstallGuide =
      cached?.reinstallGuide ?? cat?.reinstallHint ?? `Reativável via DISM /Online /Enable-Feature /FeatureName:${targetId}`;
    const payloadPresentOnDisk = cached?.payloadPresentOnDisk ?? true;
    const restorationRecipe =
      cached?.restorationRecipe ??
      classifyDebloatRestoration({
        scope: 'optional-feature',
        systemIdentifier: targetId,
        payloadPresentOnDisk,
        reinstallGuide
      });

    return {
      id: `optional-feature:${targetId}`,
      scope: 'optional-feature',
      systemIdentifier: targetId,
      targetId,
      displayName: cached?.displayName ?? cat?.label ?? targetId,
      publisher: cached?.publisher ?? 'Microsoft Windows',
      version: cached?.version ?? null,
      stateBefore: 'Enabled',
      packageFullName: null,
      packageFamilyName: null,
      installLocation: null,
      isProvisionedOrOtherUser: false,
      featureState: 'Enabled',
      payloadPresentOnDisk,
      capabilityState: null,
      restorationClass: restorationRecipe.restorationClass,
      restorationRecipe,
      restoredAt: null,
      restoreNote: null
    };
  }

  const cat = matchDebloatCatalogByCapability(targetId);
  const reinstallGuide = cached?.reinstallGuide ?? cat?.reinstallHint ?? `Reinstalável via Recursos Opcionais (${targetId}).`;
  const restorationRecipe =
    cached?.restorationRecipe ??
    classifyDebloatRestoration({
      scope: 'capability',
      systemIdentifier: targetId,
      reinstallGuide
    });

  return {
    id: `capability:${targetId}`,
    scope: 'capability',
    systemIdentifier: targetId,
    targetId,
    displayName: cached?.displayName ?? cat?.label ?? targetId,
    publisher: cached?.publisher ?? 'Microsoft Windows',
    version: cached?.version ?? null,
    stateBefore: 'Installed',
    packageFullName: null,
    packageFamilyName: null,
    installLocation: null,
    isProvisionedOrOtherUser: false,
    featureState: null,
    payloadPresentOnDisk: null,
    capabilityState: 'Installed',
    restorationClass: restorationRecipe.restorationClass,
    restorationRecipe,
    restoredAt: null,
    restoreNote: null
  };
}

export function recordPreRemovalSnapshot(
  debloatSnapshots: DebloatSnapshotService | undefined,
  logger: AppLogger | undefined,
  label: string,
  trigger: 'single' | 'batch' | 'elevated',
  items: DebloatSnapshotItem[]
): void {
  if (!debloatSnapshots || items.length === 0) return;
  try {
    debloatSnapshots.createSnapshot(label, trigger, items);
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    logger?.error('debloat', `Falha ao gravar snapshot de restauração antes da remoção: ${detail}`);
    throw new Error(`Remoção bloqueada: não foi possível gravar o snapshot de restauração (${detail}).`);
  }
}
