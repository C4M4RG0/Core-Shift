import { sanitizeConsoleOutput } from '@core/security/console-encoding';
import { runBinary } from '@core/security/exec';
import { runScriptJson } from '@core/security/powershell';
import type { AppLogger } from '@core/storage/logger';
import type {
  AppCategory,
  DebloatBatchTarget,
  DebloatElevatedRemovalResult,
  DebloatElevatedScope,
  DebloatInventoryItem,
  DebloatInventoryReport,
  DebloatQueueState,
  DebloatScope,
  InstalledAppEntry
} from '@shared/types/management';
import { AppIconResolver, type AppIconSource, type FileIconExtractor } from './app-icon-resolver';
import {
  DEBLOAT_CATALOG,
  matchDebloatCatalogByAppx,
  matchDebloatCatalogByCapability,
  matchDebloatCatalogByOptionalFeature,
  matchDebloatCatalogByWin32
} from './debloat-catalog';

/**
 * Componentes essenciais do Windows que NUNCA podem ser removidos pelo Debloat.
 */
const PROTECTED_APP_PATTERNS: ReadonlyArray<RegExp> = [
  /^Microsoft\.WindowsStore$/i,
  /^Microsoft\.StorePurchaseApp$/i,
  /^Microsoft\.DesktopAppInstaller$/i,
  /^Microsoft\.SecHealthUI$/i,
  /^Microsoft\.Windows\.SecHealthUI$/i,
  /^Microsoft\.Windows\.ShellExperienceHost$/i,
  /^Microsoft\.Windows\.StartMenuExperienceHost$/i,
  /^Microsoft\.AAD\.BrokerPlugin$/i,
  /^Microsoft\.AccountsControl$/i,
  /^Microsoft\.WindowsTerminal$/i,
  /^Microsoft\.VCLibs/i,
  /^Microsoft\.UI\.Xaml/i,
  /^Microsoft\.NET\./i,
  /^Microsoft\.WindowsAppRuntime/i,
  /^Microsoft\.Winget\.Source/i,
  /^Microsoft\.Windows\.Search/i,
  /^Microsoft\.DirectX/i,
  /^OneCoreUAP\.OneSync$/i,
  /^Microsoft\.Services\.Store/i,
  /^Windows\.CBSPreview/i,
  /^MicrosoftWindows\.Client\./i,
  /^NVIDIACorp\./i,
  /^AdvancedMicroDevicesInc/i,
  /^AppUp\.IntelGraphics/i
];

export interface RawInstalledApp {
  name: string;
  displayName: string | null;
  publisher: string | null;
  publisherDisplayName?: string | null;
  version: string | null;
  category: AppCategory;
  packageFullName: string | null;
  packageFamilyName?: string | null;
  installScope?: 'Usuário' | 'Sistema' | 'Não identificado';
  architecture?: string | null;
  signatureKind?: string | null;
  installLocation?: string | null;
  displayIcon?: string | null;
  manifestLogoRelPath?: string | null;
}

export interface RawDebloatExtendedInventory {
  isAdmin: boolean;
  provisionedAccessible: boolean;
  provisionedError: string | null;
  provisioned: Array<{
    displayName: string;
    packageName: string;
    version: string | null;
    architecture: string | null;
  }>;
  optionalFeaturesAccessible: boolean;
  optionalFeaturesError: string | null;
  optionalFeatures: Array<{
    featureName: string;
    state: string;
  }>;
  capabilitiesAccessible: boolean;
  capabilitiesError: string | null;
  capabilities: Array<{
    name: string;
    state: string;
  }>;
}

/**
 * Extrai um nome legível do publicador a partir de um certificado X.500 (CN=..., O=...)
 * apenas quando o manifesto não forneceu PublisherDisplayName.
 */
export function extractFriendlyPublisher(
  publisherDisplayName: string | null | undefined,
  rawPublisher: string | null | undefined
): { friendly: string | null; certificate: string | null } {
  const cleanDisplay = publisherDisplayName?.trim() || null;
  const cleanRaw = rawPublisher?.trim() || null;
  const looksLikeCert = Boolean(cleanRaw && /\bCN\s*=/i.test(cleanRaw));

  if (cleanDisplay && !/\bCN\s*=/i.test(cleanDisplay)) {
    return {
      friendly: cleanDisplay,
      certificate: looksLikeCert ? cleanRaw : null
    };
  }

  if (looksLikeCert && cleanRaw) {
    const oMatch = cleanRaw.match(/(?:^|,)\s*O\s*=\s*"?([^",]+)"?/i);
    if (oMatch?.[1]?.trim()) {
      return { friendly: oMatch[1].trim(), certificate: cleanRaw };
    }
    const cnMatch = cleanRaw.match(/(?:^|,)\s*CN\s*=\s*"?([^",]+)"?/i);
    const cnVal = cnMatch?.[1]?.trim() ?? '';
    // Evita exibir GUID/hash bruto como nome amigável
    const isUuidLike = /^[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}$/i.test(cnVal);
    return {
      friendly: cnVal && !isUuidLike ? cnVal : null,
      certificate: cleanRaw
    };
  }

  return { friendly: cleanRaw, certificate: null };
}

export function evaluateAppProtection(
  name: string,
  category: AppCategory
): { protected: boolean; reason: string | null } {
  if (category === 'system-essential') {
    return { protected: true, reason: 'Pacote marcado como não removível pelo Windows.' };
  }
  for (const rx of PROTECTED_APP_PATTERNS) {
    if (rx.test(name)) {
      return {
        protected: true,
        reason: 'Componente essencial (Store, segurança, driver, runtime ou shell do Windows).'
      };
    }
  }
  return { protected: false, reason: null };
}

/**
 * Gera orientação de reinstalação segura sem jamais inventar comando WinGet
 * a partir do nome interno Appx.
 */
export function buildReinstallGuide(
  category: AppCategory,
  signatureKind?: string | null,
  confirmedWingetId?: string | null,
  confirmedWingetSource?: string | null
): string | null {
  if (confirmedWingetId && confirmedWingetSource) {
    return `Reinstalável via WinGet confirmado: winget install --id "${confirmedWingetId}" --exact --source ${confirmedWingetSource}`;
  }
  if (category === 'store-appx') {
    if (signatureKind?.toLowerCase() === 'store') {
      return 'Reinstalável pela Microsoft Store usando a conta vinculada ao aplicativo.';
    }
    return 'Pacote Appx/MSIX: reinstalável pelo instalador oficial do fornecedor ou pela Microsoft Store, quando publicado lá.';
  }
  if (category === 'win32') {
    return 'Reinstalável pelo instalador oficial do fabricante.';
  }
  return null;
}

function resolveInstallOrigin(a: RawInstalledApp): string {
  if (a.category === 'win32') {
    if (a.installScope === 'Sistema') return 'Registro Win32 (HKLM — Sistema)';
    if (a.installScope === 'Usuário') return 'Registro Win32 (HKCU — Usuário)';
    return 'Registro Win32';
  }
  // Appx/MSIX identifica o tipo de pacote, NÃO comprova instalação pela Microsoft Store.
  // Apenas assinatura Store confirma distribuição via Microsoft Store.
  const sig = (a.signatureKind ?? '').toLowerCase();
  if (sig === 'store') return 'Microsoft Store (assinatura verificada)';
  if (sig === 'system') return 'Componente integrado do Windows';
  if (sig === 'developer') return 'Sideload / Desenvolvedor (Appx/MSIX)';
  return 'Não identificada (pacote Appx/MSIX)';
}

export type AppxRemover = (packageFullName: string) => Promise<{ exitCode: number; stderr: string }>;
export type DismExecutor = (args: readonly string[]) => Promise<{ exitCode: number; stdout: string; stderr: string }>;

/**
 * Allowlists fechadas da Etapa 3B para remoção elevada (Admin) de Optional Features e Capabilities.
 * Autenticação (Hello.Face), acessibilidade (Speech/Handwriting), MediaPlayback e OpenSSH
 * ficam explicitamente fora para evitar perda de acesso ou quebra de sistema.
 */
const ALLOWED_ELEVATED_OPTIONAL_FEATURES = new Set([
  'microsoftwindowspowershellv2root',
  'microsoftwindowspowershellv2',
  'recall'
]);

const ALLOWED_ELEVATED_CAPABILITY_PREFIXES = [
  'app.stepsrecorder',
  'microsoft.windows.wordpad',
  'mathrecognizer',
  'microsoft.windows.powershell.ise',
  'media.windowsmediaplayer'
];

export function isElevatedRemovalAllowed(
  scope: DebloatElevatedScope,
  name: string,
  targetId: string
): { allowed: boolean; reason: string | null } {
  if (scope === 'appx-provisioned') {
    const prot = evaluateAppProtection(name, 'store-appx');
    if (prot.protected) return { allowed: false, reason: prot.reason };
    const cat = matchDebloatCatalogByAppx(name);
    if (cat?.protected) return { allowed: false, reason: cat.protectedReason ?? 'Pacote protegido pelo catálogo.' };
    return { allowed: true, reason: null };
  }

  if (scope === 'optional-feature') {
    const ok = ALLOWED_ELEVATED_OPTIONAL_FEATURES.has(targetId.trim().toLowerCase());
    return ok
      ? { allowed: true, reason: null }
      : { allowed: false, reason: `Recurso opcional "${targetId}" fora da lista permitida para remoção.` };
  }

  const lowerCap = targetId.trim().toLowerCase();
  const ok = ALLOWED_ELEVATED_CAPABILITY_PREFIXES.some((p) => lowerCap.startsWith(p));
  return ok
    ? { allowed: true, reason: null }
    : { allowed: false, reason: `Capability "${targetId}" preservada (acessibilidade, autenticação ou fora da lista permitida).` };
}

export class AppsManager {
  private readonly iconResolver: AppIconResolver;
  private readonly iconSourcesById = new Map<string, AppIconSource>();
  private readonly queueListeners = new Set<(state: DebloatQueueState) => void>();
  private queueState: DebloatQueueState = {
    runId: null,
    running: false,
    stopAfterCurrent: false,
    startedAt: null,
    finishedAt: null,
    items: []
  };

  constructor(
    private readonly logger?: AppLogger,
    private readonly fetcher: () => Promise<{ apps: RawInstalledApp[] }> = () =>
      runScriptJson<{ apps: RawInstalledApp[] }>('apps-list', {}, 30000),
    extractFileIconPng?: FileIconExtractor,
    private readonly extendedFetcher: () => Promise<RawDebloatExtendedInventory> = () =>
      runScriptJson<RawDebloatExtendedInventory>('debloat-inventory', {}, 45000),
    private readonly appxRemover: AppxRemover = (packageFullName) =>
      runBinary(
        'powershell',
        [
          '-NoLogo',
          '-NoProfile',
          '-NonInteractive',
          '-Command',
          `[Console]::OutputEncoding = [Text.Encoding]::UTF8; Remove-AppxPackage -Package '${packageFullName}' -ErrorAction Stop`
        ],
        { timeoutMs: 30000, encoding: 'utf8' }
      ),
    private readonly dismExecutor: DismExecutor = (args) =>
      runBinary('dism', args, { timeoutMs: 120000, encoding: 'oem' })
  ) {
    this.iconResolver = new AppIconResolver(extractFileIconPng);
  }

  getDebloatQueueState(): DebloatQueueState {
    return {
      ...this.queueState,
      items: this.queueState.items.map((i) => ({ ...i }))
    };
  }

  subscribeDebloatQueue(listener: (state: DebloatQueueState) => void): () => void {
    this.queueListeners.add(listener);
    return () => {
      this.queueListeners.delete(listener);
    };
  }

  private emitQueueState(): void {
    const snap = this.getDebloatQueueState();
    for (const fn of this.queueListeners) {
      try {
        fn(snap);
      } catch {
        // ignora falha de assinante
      }
    }
  }

  stopDebloatBatchAfterCurrent(): DebloatQueueState {
    if (this.queueState.running) {
      this.queueState.stopAfterCurrent = true;
      this.emitQueueState();
    }
    return this.getDebloatQueueState();
  }

  async resolveIcon(appId: string): Promise<string | null> {
    const src = this.iconSourcesById.get(appId);
    if (!src) return null;
    return this.iconResolver.resolve(appId, src);
  }

  async list(): Promise<InstalledAppEntry[]> {
    const raw = await this.fetcher();
    this.iconSourcesById.clear();

    return (raw.apps ?? [])
      .map((a, idx) => {
        // A proteção SEMPRE usa o identificador original e imutável do pacote (`a.name`)
        const prot = evaluateAppProtection(a.name, a.category);
        const removable = a.category === 'store-appx' && Boolean(a.packageFullName) && !prot.protected;
        const id = `${a.category}:${a.packageFullName ?? a.name}:${idx}`;

        const rawDisplay = a.displayName?.trim() || null;
        const unresolvedResource = Boolean(rawDisplay && /^ms-resource:/i.test(rawDisplay));
        const resolvedDisplayName = !rawDisplay || unresolvedResource ? a.name : rawDisplay;
        const displayNameFallbackUsed = !rawDisplay || unresolvedResource;

        const pub = extractFriendlyPublisher(a.publisherDisplayName, a.publisher);
        const isAppx = a.category !== 'win32';

        const hasIconCandidate = isAppx
          ? Boolean(a.installLocation && a.manifestLogoRelPath)
          : Boolean(a.displayIcon);

        if (hasIconCandidate) {
          this.iconSourcesById.set(id, {
            kind: isAppx ? 'appx' : 'win32',
            installLocation: a.installLocation ?? null,
            manifestLogoRelPath: a.manifestLogoRelPath ?? null,
            displayIcon: a.displayIcon ?? null
          });
        }

        const catalogMatch = isAppx
          ? matchDebloatCatalogByAppx(a.name)
          : matchDebloatCatalogByWin32(resolvedDisplayName, a.name);

        return {
          id,
          name: a.name,
          displayName: resolvedDisplayName,
          publisher: pub.friendly,
          publisherCertificate: pub.certificate,
          version: a.version,
          category: prot.protected && a.category === 'store-appx' ? 'system-essential' : a.category,
          packageType: isAppx ? ('Appx/MSIX' as const) : ('Win32' as const),
          systemIdentifier: a.name,
          packageFullName: a.packageFullName,
          packageFamilyName: a.packageFamilyName ?? null,
          installOrigin: resolveInstallOrigin(a),
          installScope: a.installScope ?? (isAppx ? 'Usuário' : 'Não identificado'),
          architecture: a.architecture ?? null,
          signatureKind: a.signatureKind ?? null,
          wingetId: null,
          wingetSource: null,
          hasIconCandidate,
          displayNameFallbackUsed,
          removable,
          protected: prot.protected,
          protectedReason: prot.reason,
          reinstallGuide: buildReinstallGuide(a.category, a.signatureKind, null, null),
          debloatCategory: catalogMatch?.category ?? (prot.protected ? 'system-protected' : 'other'),
          debloatRisk: prot.protected ? 'protected' : catalogMatch?.risk ?? 'moderate',
          dependenciesNote: catalogMatch?.dependenciesNote ?? null,
          alternativeAction: catalogMatch?.alternativeAction ?? null,
          requiresIndividualAction: catalogMatch?.requiresIndividualAction ?? false,
          presetTags: catalogMatch?.presetTags ? [...catalogMatch.presetTags] : []
        };
      })
      .sort((a, b) => a.displayName.localeCompare(b.displayName, 'pt-BR'));
  }

  /**
   * Inventário ampliado somente leitura para o Debloat (Etapa 2A).
   * Combina Appx do usuário atual, pacotes provisionados, Win32 rastreados,
   * Optional Features e Capabilities, diferenciando escopos e motivos de ausência/proteção.
   */
  async getDebloatInventory(): Promise<DebloatInventoryReport> {
    const [installed, extended] = await Promise.all([this.list(), this.extendedFetcher()]);
    const items: DebloatInventoryItem[] = [];
    const matchedCatalogIds = new Set<string>();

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
        reinstallGuide: app.reinstallGuide ?? catalogMatch?.reinstallHint ?? null,
        statusDetail: isProtected
          ? protectedReason
          : !isAppx
            ? 'Aplicativo Win32 em modo somente inventário no Debloat; preserve dados/licenças.'
            : null,
        presetTags: catalogMatch?.presetTags ? [...catalogMatch.presetTags] : [],
        iconAppId: app.id,
        hasIconCandidate: Boolean(app.hasIconCandidate)
      });
    }

    // 2. Pacotes provisionados (escopo separado de appx-user)
    for (const prov of extended.provisioned ?? []) {
      const catalogMatch = matchDebloatCatalogByAppx(prov.displayName);
      if (catalogMatch) matchedCatalogIds.add(catalogMatch.id);
      const prot = evaluateAppProtection(prov.displayName, 'store-appx');
      const isProtected = prot.protected || Boolean(catalogMatch?.protected);
      const protectedReason = prot.reason ?? catalogMatch?.protectedReason ?? null;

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
        reinstallGuide: catalogMatch?.reinstallHint ?? buildReinstallGuide('store-appx', null, null, null),
        statusDetail: isProtected
          ? protectedReason
          : 'Provisionado para novos perfis de usuário (somente inventário na Etapa 2A; operação com elevação prevista para Etapa 3B).',
        presetTags: catalogMatch?.presetTags ? [...catalogMatch.presetTags] : [],
        iconAppId: null,
        hasIconCandidate: false
      });
    }

    // 3. Optional Features do Windows
    for (const feat of extended.optionalFeatures ?? []) {
      const catalogMatch = matchDebloatCatalogByOptionalFeature(feat.featureName);
      if (catalogMatch) matchedCatalogIds.add(catalogMatch.id);
      const isEnabled = /enabled/i.test(feat.state);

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
        reinstallGuide: catalogMatch?.reinstallHint ?? 'Ativar ou desativar recursos do Windows.',
        statusDetail: isEnabled
          ? 'Recurso opcional habilitado (somente inventário na Etapa 2A).'
          : `Estado atual no Windows: ${feat.state}.`,
        presetTags: [],
        iconAppId: null,
        hasIconCandidate: false
      });
    }

    // 4. Capabilities (Features on Demand)
    for (const cap of extended.capabilities ?? []) {
      const catalogMatch = matchDebloatCatalogByCapability(cap.name);
      if (catalogMatch) matchedCatalogIds.add(catalogMatch.id);
      const isInstalled = /installed/i.test(cap.state);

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
        reinstallGuide: catalogMatch?.reinstallHint ?? 'Recursos Opcionais do Windows.',
        statusDetail: isInstalled
          ? 'Capability instalada (somente inventário na Etapa 2A).'
          : `Estado atual no Windows: ${cap.state}.`,
        presetTags: [],
        iconAppId: null,
        hasIconCandidate: false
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
        hasIconCandidate: false
      });
    }

    items.sort((a, b) => a.displayName.localeCompare(b.displayName, 'pt-BR'));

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

    return {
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
  }

  /**
   * Remove exclusivamente um pacote Microsoft Store (Appx) do usuário atual
   * após checagem dupla contra a lista de proteção usando o identificador imutável.
   */
  async removeAppx(name: string, packageFullName: string): Promise<{ removed: boolean; reinstallGuide: string | null }> {
    const prot = evaluateAppProtection(name, 'store-appx');
    if (prot.protected) {
      throw new Error(`APP_PROTECTED: ${prot.reason}`);
    }
    if (!/^[A-Za-z0-9._\-+~]{5,200}$/.test(packageFullName)) {
      throw new Error('Identificador PackageFullName inválido.');
    }

    const res = await this.appxRemover(packageFullName);
    if (res.exitCode !== 0) {
      throw new Error(sanitizeConsoleOutput(res.stderr) || `Falha ao remover pacote (código ${res.exitCode}).`);
    }
    const catalogMatch = matchDebloatCatalogByAppx(name);
    const reinstallGuide = catalogMatch?.reinstallHint ?? buildReinstallGuide('store-appx', null, null, null);
    this.logger?.info('debloat', `Pacote Appx removido pelo usuário: ${name} (${packageFullName})`);
    return { removed: true, reinstallGuide };
  }

  /**
   * Executa remoção sequencial seletiva de pacotes Appx do usuário atual (Etapa 2B).
   * Revalida proteção imediatamente antes de cada item, suporta parar após o item atual
   * e devolve relatório completo por item com orientação de reinstalação.
   */
  startDebloatBatch(
    targets: readonly DebloatBatchTarget[],
    onFinished?: (finalState: DebloatQueueState) => void
  ): DebloatQueueState {
    if (this.queueState.running) {
      throw new Error('Já existe uma fila de remoção de aplicativos em andamento.');
    }

    const seen = new Set<string>();
    const uniqueTargets: DebloatBatchTarget[] = [];
    for (const t of targets) {
      const key = t.packageFullName.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      uniqueTargets.push(t);
    }

    if (uniqueTargets.length === 0) {
      throw new Error('Selecione ao menos um pacote elegível para remoção.');
    }

    const runId = `debloat-${Date.now()}`;
    this.queueState = {
      runId,
      running: true,
      stopAfterCurrent: false,
      startedAt: Date.now(),
      finishedAt: null,
      items: uniqueTargets.map((t) => {
        const cat = matchDebloatCatalogByAppx(t.name);
        return {
          name: t.name,
          packageFullName: t.packageFullName,
          displayName: t.displayName,
          status: 'queued',
          message: null,
          reinstallGuide: cat?.reinstallHint ?? buildReinstallGuide('store-appx', null, null, null),
          startedAt: null,
          finishedAt: null
        };
      })
    };
    this.emitQueueState();

    void this.runDebloatQueueLoop(onFinished);
    return this.getDebloatQueueState();
  }

  private async runDebloatQueueLoop(onFinished?: (finalState: DebloatQueueState) => void): Promise<void> {
    try {
      for (const item of this.queueState.items) {
        if (this.queueState.stopAfterCurrent) {
          item.status = 'not-started';
          item.message = 'Cancelado pelo usuário antes de iniciar.';
          this.emitQueueState();
          continue;
        }

        item.startedAt = Date.now();
        // Revalidação obrigatória imediatamente antes de agir
        const prot = evaluateAppProtection(item.name, 'store-appx');
        const cat = matchDebloatCatalogByAppx(item.name);
        if (prot.protected || cat?.protected) {
          item.status = 'blocked-protected';
          item.message = prot.reason ?? cat?.protectedReason ?? 'Pacote protegido pelo CoreShift.';
          item.finishedAt = Date.now();
          this.emitQueueState();
          continue;
        }

        item.status = 'removing';
        item.message = 'Removendo pacote do usuário atual…';
        this.emitQueueState();

        try {
          const res = await this.removeAppx(item.name, item.packageFullName);
          item.status = 'removed';
          item.reinstallGuide = res.reinstallGuide ?? item.reinstallGuide;
          item.message = 'Removido do usuário atual com sucesso.';
        } catch (err) {
          item.status = 'failed';
          item.message = err instanceof Error ? err.message : String(err);
        } finally {
          item.finishedAt = Date.now();
          this.emitQueueState();
        }
      }
    } finally {
      this.queueState.running = false;
      this.queueState.finishedAt = Date.now();
      const finalSnap = this.getDebloatQueueState();
      this.emitQueueState();
      onFinished?.(finalSnap);
    }
  }

  /**
   * Remoção elevada individual via DISM (sem shell) para pacotes provisionados,
   * Optional Features e Capabilities aprovados na allowlist fechada (Etapa 3B).
   */
  async removeElevatedDebloatItem(
    scope: DebloatElevatedScope,
    name: string,
    targetId: string
  ): Promise<DebloatElevatedRemovalResult> {
    if (!/^[A-Za-z0-9._\-+~]{2,220}$/.test(targetId)) {
      throw new Error('Identificador técnico inválido para remoção elevada.');
    }

    const check = isElevatedRemovalAllowed(scope, name, targetId);
    if (!check.allowed) {
      throw new Error(`APP_PROTECTED: ${check.reason ?? 'Operação não permitida para este componente.'}`);
    }

    let args: string[];
    let reinstallGuide: string | null = null;
    if (scope === 'appx-provisioned') {
      args = ['/Online', '/Remove-ProvisionedAppxPackage', `/PackageName:${targetId}`];
      const cat = matchDebloatCatalogByAppx(name);
      reinstallGuide = cat?.reinstallHint ?? buildReinstallGuide('store-appx', null, null, null);
    } else if (scope === 'optional-feature') {
      args = ['/Online', '/Disable-Feature', `/FeatureName:${targetId}`, '/NoRestart'];
      const cat = matchDebloatCatalogByOptionalFeature(targetId);
      reinstallGuide = cat?.reinstallHint ?? `Reativável via DISM /Online /Enable-Feature /FeatureName:${targetId}`;
    } else {
      args = ['/Online', '/Remove-Capability', `/CapabilityName:${targetId}`];
      const cat = matchDebloatCatalogByCapability(targetId);
      reinstallGuide = cat?.reinstallHint ?? `Reinstalável via Recursos Opcionais (${targetId}).`;
    }

    const res = await this.dismExecutor(args);
    // 0 = sucesso; 3010 = sucesso com reinicialização pendente (ERROR_SUCCESS_REBOOT_REQUIRED)
    if (res.exitCode !== 0 && res.exitCode !== 3010) {
      const errText = sanitizeConsoleOutput([res.stderr, res.stdout].filter(Boolean).join(' '));
      if (res.exitCode === 740 || /\b(?:740|0x2e4)\b/i.test(errText)) {
        throw new Error('Esta operação exige que o CoreShift seja executado como Administrador.');
      }
      throw new Error(errText || `DISM retornou código ${res.exitCode}.`);
    }

    const rebootRequired = res.exitCode === 3010;
    this.logger?.info('debloat', `Remoção elevada concluída (${scope}): ${targetId}`, { rebootRequired });
    return {
      removed: true,
      rebootRequired,
      reinstallGuide,
      message: rebootRequired
        ? 'Operação concluída com sucesso. Reinicie o computador para finalizar a alteração.'
        : 'Operação elevada concluída com sucesso.'
    };
  }
}
