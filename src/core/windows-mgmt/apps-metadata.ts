import type { AppCategory, DebloatElevatedScope } from '@shared/types/management';
import { matchDebloatCatalogByAppx } from './debloat-catalog';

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

export type AppxRemover = (packageFullName: string) => Promise<{ exitCode: number; stderr: string }>;
export type DismExecutor = (args: readonly string[]) => Promise<{ exitCode: number; stdout: string; stderr: string }>;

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

export function resolveInstallOrigin(a: RawInstalledApp): string {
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
