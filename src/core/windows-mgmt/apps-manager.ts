import { runBinary } from '@core/security/exec';
import { runScriptJson } from '@core/security/powershell';
import type { AppLogger } from '@core/storage/logger';
import type { AppCategory, InstalledAppEntry } from '@shared/types/management';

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
  displayName: string;
  publisher: string | null;
  version: string | null;
  category: AppCategory;
  packageFullName: string | null;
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

export function buildReinstallGuide(name: string, category: AppCategory): string | null {
  if (category === 'store-appx') {
    return `Reinstalável pela Microsoft Store ou via terminal: winget install "${name}"`;
  }
  if (category === 'win32') {
    return 'Reinstalável pelo instalador oficial do fabricante ou via winget.';
  }
  return null;
}

export class AppsManager {
  constructor(
    private readonly logger?: AppLogger,
    private readonly fetcher: () => Promise<{ apps: RawInstalledApp[] }> = () =>
      runScriptJson<{ apps: RawInstalledApp[] }>('apps-list', {}, 30000)
  ) {}

  async list(): Promise<InstalledAppEntry[]> {
    const raw = await this.fetcher();
    return (raw.apps ?? [])
      .map((a, idx) => {
        const prot = evaluateAppProtection(a.name, a.category);
        const removable = a.category === 'store-appx' && Boolean(a.packageFullName) && !prot.protected;
        return {
          id: `${a.category}:${a.packageFullName ?? a.name}:${idx}`,
          name: a.name,
          displayName: a.displayName,
          publisher: a.publisher,
          version: a.version,
          category: prot.protected && a.category === 'store-appx' ? 'system-essential' : a.category,
          packageFullName: a.packageFullName,
          removable,
          protected: prot.protected,
          protectedReason: prot.reason,
          reinstallGuide: buildReinstallGuide(a.displayName, a.category)
        };
      })
      .sort((a, b) => a.displayName.localeCompare(b.displayName, 'pt-BR'));
  }

  /**
   * Remove exclusivamente um pacote Microsoft Store (Appx) do usuário atual
   * após checagem dupla contra a lista de proteção.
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
    return { removed: true, reinstallGuide: buildReinstallGuide(name, 'store-appx') };
  }
}
