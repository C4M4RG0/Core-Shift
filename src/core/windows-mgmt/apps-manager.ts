import { runBinary } from '@core/security/exec';
import { runScriptJson } from '@core/security/powershell';
import type { AppLogger } from '@core/storage/logger';
import type { AppCategory, InstalledAppEntry } from '@shared/types/management';
import { AppIconResolver, type AppIconSource, type FileIconExtractor } from './app-icon-resolver';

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

export class AppsManager {
  private readonly iconResolver: AppIconResolver;
  private readonly iconSourcesById = new Map<string, AppIconSource>();

  constructor(
    private readonly logger?: AppLogger,
    private readonly fetcher: () => Promise<{ apps: RawInstalledApp[] }> = () =>
      runScriptJson<{ apps: RawInstalledApp[] }>('apps-list', {}, 30000),
    extractFileIconPng?: FileIconExtractor
  ) {
    this.iconResolver = new AppIconResolver(extractFileIconPng);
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
          reinstallGuide: buildReinstallGuide(a.category, a.signatureKind, null, null)
        };
      })
      .sort((a, b) => a.displayName.localeCompare(b.displayName, 'pt-BR'));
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

    const res = await runBinary(
      'powershell',
      ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', `Remove-AppxPackage -Package '${packageFullName}' -ErrorAction Stop`],
      { timeoutMs: 30000 }
    );
    if (res.exitCode !== 0) {
      throw new Error(res.stderr.trim() || `Falha ao remover pacote (código ${res.exitCode}).`);
    }
    this.logger?.info('debloat', `Pacote Appx removido pelo usuário: ${name} (${packageFullName})`);
    return { removed: true, reinstallGuide: buildReinstallGuide('store-appx', null, null, null) };
  }
}
