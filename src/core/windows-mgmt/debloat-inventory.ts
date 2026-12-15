import type {
  DebloatInventoryItem,
  DebloatInventoryReport,
  DebloatScope,
  InstalledAppEntry
} from '@shared/types/management';
import {
  buildReinstallGuide,
  evaluateAppProtection,
  isElevatedRemovalAllowed,
  type RawDebloatExtendedInventory
} from './apps-metadata';
import {
  DEBLOAT_CATALOG,
  matchDebloatCatalogByAppx,
  matchDebloatCatalogByCapability,
  matchDebloatCatalogByOptionalFeature,
  matchDebloatCatalogByWin32,
  resolveCatalogMsStoreEntry
} from './debloat-catalog';
import { classifyDebloatRestoration } from './debloat-snapshot-service';

/**
 * Monta o inventário ampliado somente leitura para o Debloat (Etapa 2A).
 * Combina Appx do usuário atual, pacotes provisionados, Win32 rastreados,
 * Optional Features e Capabilities, diferenciando escopos e motivos de ausência/proteção.
 */
export function buildDebloatInventory(
  installed: InstalledAppEntry[],
  extended: RawDebloatExtendedInventory
): { report: DebloatInventoryReport; inventoryByKey: Map<string, DebloatInventoryItem> } {
  const items: DebloatInventoryItem[] = [];
  const matchedCatalogIds = new Set<string>();
  const provisionedNames = new Set((extended.provisioned ?? []).map((p) => p.displayName.toLowerCase()));

  // 1. Appx do usuário atual + Win32 relevantes do catálogo (ex.: OneDrive, Office suíte)
  for (const app of installed) {
    const isAppx = app.category !== 'win32';
    const catalogMatch = isAppx
      ? matchDebloatCatalogByAppx(app.name)
      : matchDebloatCatalogByWin32(app.displayName, app.name);

    // Para Win32, inclui no inventário de Debloat apenas itens rastreados pelo catálogo (ex.: OneDrive, Office)
    if (!isAppx && !catalogMatch) continue;
    if (catalogMatch) matchedCatalogIds.add(catalogMatch.id);

    const isProtected = app.protected || Boolean(catalogMatch?.protected);
    const protectedReason = app.protectedReason ?? catalogMatch?.protectedReason ?? null;
    const reinstallGuide = app.reinstallGuide ?? catalogMatch?.reinstallHint ?? null;
    const isProvisionedOrOtherUser = isAppx
      ? provisionedNames.has(app.name.toLowerCase()) || app.installScope === 'Sistema'
      : false;
    const storeEntry = isAppx ? resolveCatalogMsStoreEntry(catalogMatch, app.name) : null;
    const restorationRecipe = classifyDebloatRestoration({
      scope: isAppx ? 'appx-user' : 'win32',
      systemIdentifier: app.name,
      installLocation: app.installLocation ?? null,
      isProvisionedOrOtherUser,
      msStoreId: storeEntry?.msStoreId,
      msStoreEvidence: storeEntry?.evidence,
      deprecatedInModernWin11: catalogMatch?.deprecatedInModernWin11,
      reinstallGuide
    });

    items.push({
      id: isAppx ? `appx-user:${app.packageFullName ?? app.name}` : `win32:${app.name}`,
      catalogId: catalogMatch?.id ?? null,
      displayName: app.displayName,
      systemIdentifier: app.name,
      packageFullName: app.packageFullName,
      packageFamilyName: app.packageFamilyName ?? null,
      scope: isAppx ? 'appx-user' : 'win32',
      category: catalogMatch?.category ?? (isProtected ? 'system-protected' : 'other'),
      status: isProtected ? 'protected' : 'present',
      risk: isProtected ? 'protected' : catalogMatch?.risk ?? 'moderate',
      publisher: app.publisher,
      publisherCertificate: app.publisherCertificate ?? null,
      version: app.version,
      installOrigin: app.installOrigin ?? (isAppx ? 'Pacote Appx/MSIX' : 'Registro Win32'),
      removableNow: isAppx && app.removable && !isProtected,
      requiresAdmin: false,
      requiresIndividualAction: catalogMatch?.requiresIndividualAction ?? !isAppx,
      protected: isProtected,
      protectedReason,
      dependenciesNote: catalogMatch?.dependenciesNote ?? null,
      alternativeAction: catalogMatch?.alternativeAction ?? null,
      reinstallGuide,
      statusDetail: isProtected
        ? protectedReason
        : !isAppx
          ? 'Aplicativo Win32 em modo somente inventário no Debloat; preserve dados/licenças.'
          : null,
      presetTags: catalogMatch?.presetTags ? [...catalogMatch.presetTags] : [],
      iconAppId: app.id,
      hasIconCandidate: Boolean(app.hasIconCandidate),
      installLocation: app.installLocation ?? null,
      isProvisionedOrOtherUser,
      payloadPresentOnDisk: null,
      restorationClass: restorationRecipe.restorationClass,
      restorationRecipe
    });
  }

  // 2. Pacotes provisionados (escopo separado de appx-user)
  for (const prov of extended.provisioned ?? []) {
    const catalogMatch = matchDebloatCatalogByAppx(prov.displayName);
    if (catalogMatch) matchedCatalogIds.add(catalogMatch.id);
    const prot = evaluateAppProtection(prov.displayName, 'store-appx');
    const isProtected = prot.protected || Boolean(catalogMatch?.protected);
    const protectedReason = prot.reason ?? catalogMatch?.protectedReason ?? null;
    const reinstallGuide = catalogMatch?.reinstallHint ?? buildReinstallGuide('store-appx', null, null, null);
    const storeEntry = resolveCatalogMsStoreEntry(catalogMatch, prov.displayName);
    const restorationRecipe = classifyDebloatRestoration({
      scope: 'appx-provisioned',
      systemIdentifier: prov.displayName,
      msStoreId: storeEntry?.msStoreId,
      msStoreEvidence: storeEntry?.evidence,
      deprecatedInModernWin11: catalogMatch?.deprecatedInModernWin11,
      reinstallGuide
    });

    items.push({
      id: `appx-provisioned:${prov.packageName}`,
      catalogId: catalogMatch?.id ?? null,
      displayName: catalogMatch?.label ?? prov.displayName,
      systemIdentifier: prov.displayName,
      packageFullName: prov.packageName,
      packageFamilyName: null,
      scope: 'appx-provisioned',
      category: catalogMatch?.category ?? (isProtected ? 'system-protected' : 'other'),
      status: isProtected ? 'protected' : 'present',
      risk: isProtected ? 'protected' : catalogMatch?.risk ?? 'moderate',
      publisher: null,
      publisherCertificate: null,
      version: prov.version,
      installOrigin: 'Pacote provisionado (novos usuários)',
      removableNow: false,
      elevatedRemovable:
        extended.isAdmin &&
        !isProtected &&
        isElevatedRemovalAllowed('appx-provisioned', prov.displayName, prov.packageName).allowed,
      requiresAdmin: true,
      requiresIndividualAction: true,
      protected: isProtected,
      protectedReason,
      dependenciesNote: catalogMatch?.dependenciesNote ?? null,
      alternativeAction: catalogMatch?.alternativeAction ?? null,
      reinstallGuide,
      statusDetail: isProtected
        ? protectedReason
        : 'Provisionado para novos perfis de usuário (remoção individual com privilégio de Administrador).',
      presetTags: catalogMatch?.presetTags ? [...catalogMatch.presetTags] : [],
      iconAppId: null,
      hasIconCandidate: false,
      installLocation: null,
      isProvisionedOrOtherUser: true,
      payloadPresentOnDisk: null,
      restorationClass: restorationRecipe.restorationClass,
      restorationRecipe
    });
  }

  // 3. Optional Features do Windows
  for (const feat of extended.optionalFeatures ?? []) {
    const catalogMatch = matchDebloatCatalogByOptionalFeature(feat.featureName);
    if (catalogMatch) matchedCatalogIds.add(catalogMatch.id);
    const isEnabled = /enabled/i.test(feat.state);
    const payloadPresentOnDisk = !/payloadremoved/i.test(feat.state);
    const reinstallGuide = catalogMatch?.reinstallHint ?? 'Ativar ou desativar recursos do Windows.';
    const restorationRecipe = classifyDebloatRestoration({
      scope: 'optional-feature',
      systemIdentifier: feat.featureName,
      payloadPresentOnDisk,
      reinstallGuide
    });

    items.push({
      id: `optional-feature:${feat.featureName}`,
      catalogId: catalogMatch?.id ?? null,
      displayName: catalogMatch?.label ?? feat.featureName,
      systemIdentifier: feat.featureName,
      packageFullName: null,
      packageFamilyName: null,
      scope: 'optional-feature',
      category: catalogMatch?.category ?? 'optional-features',
      status: isEnabled ? 'present' : catalogMatch?.deprecatedInModernWin11 ? 'deprecated' : 'absent',
      risk: catalogMatch?.risk ?? 'moderate',
      publisher: 'Microsoft Windows',
      publisherCertificate: null,
      version: null,
      installOrigin: `Recurso Opcional (${feat.state})`,
      removableNow: false,
      elevatedRemovable:
        extended.isAdmin &&
        isEnabled &&
        isElevatedRemovalAllowed('optional-feature', feat.featureName, feat.featureName).allowed,
      requiresAdmin: true,
      requiresIndividualAction: catalogMatch?.requiresIndividualAction ?? true,
      protected: Boolean(catalogMatch?.protected),
      protectedReason: catalogMatch?.protectedReason ?? null,
      dependenciesNote: catalogMatch?.dependenciesNote ?? null,
      alternativeAction: catalogMatch?.alternativeAction ?? null,
      reinstallGuide,
      statusDetail: isEnabled
        ? 'Recurso opcional habilitado no Windows.'
        : `Estado atual no Windows: ${feat.state}.`,
      presetTags: [],
      iconAppId: null,
      hasIconCandidate: false,
      installLocation: null,
      isProvisionedOrOtherUser: false,
      payloadPresentOnDisk,
      restorationClass: restorationRecipe.restorationClass,
      restorationRecipe
    });
  }

  // 4. Capabilities (Features on Demand)
  for (const cap of extended.capabilities ?? []) {
    const catalogMatch = matchDebloatCatalogByCapability(cap.name);
    if (catalogMatch) matchedCatalogIds.add(catalogMatch.id);
    const isInstalled = /installed/i.test(cap.state);
    const reinstallGuide = catalogMatch?.reinstallHint ?? 'Recursos Opcionais do Windows.';
    const restorationRecipe = classifyDebloatRestoration({
      scope: 'capability',
      systemIdentifier: cap.name,
      reinstallGuide
    });

    items.push({
      id: `capability:${cap.name}`,
      catalogId: catalogMatch?.id ?? null,
      displayName: catalogMatch?.label ?? cap.name,
      systemIdentifier: cap.name,
      packageFullName: null,
      packageFamilyName: null,
      scope: 'capability',
      category: catalogMatch?.category ?? 'optional-features',
      status: isInstalled ? 'present' : catalogMatch?.deprecatedInModernWin11 ? 'deprecated' : 'absent',
      risk: catalogMatch?.risk ?? 'moderate',
      publisher: 'Microsoft Windows',
      publisherCertificate: null,
      version: null,
      installOrigin: `Capability / FOD (${cap.state})`,
      removableNow: false,
      elevatedRemovable:
        extended.isAdmin &&
        isInstalled &&
        isElevatedRemovalAllowed('capability', cap.name, cap.name).allowed,
      requiresAdmin: true,
      requiresIndividualAction: catalogMatch?.requiresIndividualAction ?? true,
      protected: Boolean(catalogMatch?.protected),
      protectedReason: catalogMatch?.protectedReason ?? null,
      dependenciesNote: catalogMatch?.dependenciesNote ?? null,
      alternativeAction: catalogMatch?.alternativeAction ?? null,
      reinstallGuide,
      statusDetail: isInstalled
        ? 'Capability instalada no Windows.'
        : `Estado atual no Windows: ${cap.state}.`,
      presetTags: [],
      iconAppId: null,
      hasIconCandidate: false,
      installLocation: null,
      isProvisionedOrOtherUser: false,
      payloadPresentOnDisk: null,
      restorationClass: restorationRecipe.restorationClass,
      restorationRecipe
    });
  }

  // 5. Itens do catálogo não encontrados nos escopos lidos (ausentes, descontinuados ou sem elevação)
  for (const entry of DEBLOAT_CATALOG) {
    if (matchedCatalogIds.has(entry.id)) continue;

    const onlyOptional =
      Boolean(entry.optionalFeatureNames?.length) &&
      !entry.appxNames?.length &&
      !entry.appxPrefixes?.length &&
      !entry.win32Patterns?.length &&
      !entry.capabilityPrefixes?.length;
    const onlyCapability =
      Boolean(entry.capabilityPrefixes?.length) &&
      !entry.appxNames?.length &&
      !entry.appxPrefixes?.length &&
      !entry.win32Patterns?.length &&
      !entry.optionalFeatureNames?.length;
    const hasOptionalOrCap = Boolean(entry.optionalFeatureNames?.length || entry.capabilityPrefixes?.length);

    const primaryScope: DebloatScope = onlyOptional
      ? 'optional-feature'
      : onlyCapability
        ? 'capability'
        : entry.win32Patterns?.length && !entry.appxNames?.length
          ? 'win32'
          : 'appx-user';

    const blockedByAdmin =
      (primaryScope === 'optional-feature' && !extended.optionalFeaturesAccessible) ||
      (primaryScope === 'capability' && !extended.capabilitiesAccessible) ||
      (hasOptionalOrCap &&
        !entry.appxNames?.length &&
        (!extended.optionalFeaturesAccessible || !extended.capabilitiesAccessible));

    const status = entry.protected
      ? 'protected'
      : blockedByAdmin
        ? 'requires-admin'
        : entry.deprecatedInModernWin11
          ? 'deprecated'
          : 'absent';

    const primaryId =
      entry.appxNames?.[0] ??
      entry.appxPrefixes?.[0] ??
      entry.optionalFeatureNames?.[0] ??
      entry.capabilityPrefixes?.[0] ??
      entry.id;

    const storeEntry = resolveCatalogMsStoreEntry(entry, primaryId);
    const restorationRecipe = classifyDebloatRestoration({
      scope: primaryScope,
      systemIdentifier: primaryId,
      msStoreId: storeEntry?.msStoreId,
      msStoreEvidence: storeEntry?.evidence,
      deprecatedInModernWin11: entry.deprecatedInModernWin11,
      reinstallGuide: entry.reinstallHint ?? null
    });

    items.push({
      id: `catalog:${entry.id}`,
      catalogId: entry.id,
      displayName: entry.label,
      systemIdentifier: primaryId,
      packageFullName: null,
      packageFamilyName: null,
      scope: primaryScope,
      category: entry.category,
      status,
      risk: entry.risk,
      publisher: null,
      publisherCertificate: null,
      version: null,
      installOrigin:
        status === 'requires-admin'
          ? 'Consulta requer elevação (Administrador)'
          : status === 'deprecated'
            ? 'Não detectado (descontinuado em builds recentes)'
            : 'Não detectado neste computador',
      removableNow: false,
      requiresAdmin: blockedByAdmin || primaryScope === 'optional-feature' || primaryScope === 'capability',
      requiresIndividualAction: Boolean(entry.requiresIndividualAction),
      protected: Boolean(entry.protected),
      protectedReason: entry.protectedReason ?? null,
      dependenciesNote: entry.dependenciesNote ?? null,
      alternativeAction: entry.alternativeAction ?? null,
      reinstallGuide: entry.reinstallHint ?? null,
      statusDetail:
        status === 'requires-admin'
          ? 'Execute o CoreShift como Administrador para consultar este escopo.'
          : status === 'deprecated'
            ? 'Componente ausente ou descontinuado neste build do Windows.'
            : status === 'protected'
              ? entry.protectedReason ?? 'Componente protegido do sistema.'
              : 'Não instalado no usuário atual.',
      presetTags: entry.presetTags ? [...entry.presetTags] : [],
      iconAppId: null,
      hasIconCandidate: false,
      installLocation: null,
      isProvisionedOrOtherUser: false,
      payloadPresentOnDisk: primaryScope === 'optional-feature' ? true : null,
      restorationClass: restorationRecipe.restorationClass,
      restorationRecipe
    });
  }

  items.sort((a, b) => a.displayName.localeCompare(b.displayName, 'pt-BR'));

  const inventoryByKey = new Map<string, DebloatInventoryItem>();
  for (const item of items) {
    const primaryKey = `${item.scope}:${(item.packageFullName ?? item.systemIdentifier).toLowerCase()}`;
    inventoryByKey.set(primaryKey, item);
    const secondaryKey = `${item.scope}:${item.systemIdentifier.toLowerCase()}`;
    if (!inventoryByKey.has(secondaryKey)) {
      inventoryByKey.set(secondaryKey, item);
    }
  }

  const byScope: Record<DebloatScope, number> = {
    'appx-user': 0,
    'appx-provisioned': 0,
    win32: 0,
    'optional-feature': 0,
    capability: 0,
    'visibility-policy': 0
  };
  for (const it of items) {
    byScope[it.scope] += 1;
  }

  const accessNotes: string[] = [];
  if (extended.provisionedError) accessNotes.push(extended.provisionedError);
  if (extended.optionalFeaturesError) accessNotes.push(extended.optionalFeaturesError);
  if (extended.capabilitiesError) accessNotes.push(extended.capabilitiesError);

  const report: DebloatInventoryReport = {
    scannedAt: Date.now(),
    isAdmin: extended.isAdmin,
    provisionedAccessible: extended.provisionedAccessible,
    optionalFeaturesAccessible: extended.optionalFeaturesAccessible,
    capabilitiesAccessible: extended.capabilitiesAccessible,
    accessNotes,
    items,
    counts: {
      total: items.length,
      present: items.filter((i) => i.status === 'present').length,
      absent: items.filter((i) => i.status === 'absent').length,
      protected: items.filter((i) => i.status === 'protected').length,
      requiresAdmin: items.filter((i) => i.status === 'requires-admin').length,
      deprecated: items.filter((i) => i.status === 'deprecated').length,
      byScope
    }
  };

  return { report, inventoryByKey };
}
