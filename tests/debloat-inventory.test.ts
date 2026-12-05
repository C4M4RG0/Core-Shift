import { describe, expect, it } from 'vitest';
import {
  AppsManager,
  evaluateAppProtection,
  type RawDebloatExtendedInventory,
  type RawInstalledApp
} from '@core/windows-mgmt/apps-manager';
import {
  DEBLOAT_CATALOG,
  matchDebloatCatalogByAppx,
  matchDebloatCatalogByCapability,
  matchDebloatCatalogByOptionalFeature,
  matchDebloatCatalogByWin32
} from '@core/windows-mgmt/debloat-catalog';

describe('Etapa 2A — Inventário ampliado de Debloat (somente leitura)', () => {
  it('diferencia múltiplos escopos do mesmo produto (Paint em appx-user, provisioned e capability)', async () => {
    const rawApps: RawInstalledApp[] = [
      {
        name: 'Microsoft.Paint',
        displayName: 'Paint',
        publisher: 'CN=Microsoft Corporation',
        publisherDisplayName: 'Microsoft Corporation',
        version: '11.2408.30.0',
        category: 'store-appx',
        packageFullName: 'Microsoft.Paint_11.2408.30.0_x64__8wekyb3d8bbwe',
        signatureKind: 'Store'
      }
    ];

    const extended: RawDebloatExtendedInventory = {
      isAdmin: true,
      provisionedAccessible: true,
      provisionedError: null,
      provisioned: [
        {
          displayName: 'Microsoft.Paint',
          packageName: 'Microsoft.Paint_11.2408.30.0_neutral_~_8wekyb3d8bbwe',
          version: '11.2408.30.0',
          architecture: 'neutral'
        }
      ],
      optionalFeaturesAccessible: true,
      optionalFeaturesError: null,
      optionalFeatures: [],
      capabilitiesAccessible: true,
      capabilitiesError: null,
      capabilities: [
        {
          name: 'Microsoft.Windows.MSPaint~~~~0.0.1.0',
          state: 'Installed'
        }
      ]
    };

    const mgr = new AppsManager(
      undefined,
      async () => ({ apps: rawApps }),
      undefined,
      async () => extended
    );

    const report = await mgr.getDebloatInventory();
    const paintItems = report.items.filter((i) => i.catalogId === 'app.paint');

    expect(paintItems.map((i) => i.scope).sort()).toEqual([
      'appx-provisioned',
      'appx-user',
      'capability'
    ]);
    expect(paintItems.find((i) => i.scope === 'appx-user')?.removableNow).toBe(true);
    expect(paintItems.find((i) => i.scope === 'appx-provisioned')?.removableNow).toBe(false);
    expect(paintItems.find((i) => i.scope === 'capability')?.removableNow).toBe(false);
  });

  it('degrada com segurança quando executa como usuário comum (sem Admin)', async () => {
    const rawApps: RawInstalledApp[] = [
      {
        name: 'Clipchamp.Clipchamp',
        displayName: 'Microsoft Clipchamp',
        publisher: 'CN=Microsoft',
        publisherDisplayName: 'Microsoft',
        version: '3.0.0',
        category: 'store-appx',
        packageFullName: 'Clipchamp.Clipchamp_3.0.0_x64__yxz26nhyzhsrt',
        signatureKind: 'Store'
      }
    ];

    const extended: RawDebloatExtendedInventory = {
      isAdmin: false,
      provisionedAccessible: false,
      provisionedError: 'Requer execução como Administrador para pacotes provisionados.',
      provisioned: [],
      optionalFeaturesAccessible: false,
      optionalFeaturesError: 'Requer execução como Administrador para recursos opcionais.',
      optionalFeatures: [],
      capabilitiesAccessible: false,
      capabilitiesError: 'Requer execução como Administrador para capabilities.',
      capabilities: []
    };

    const mgr = new AppsManager(
      undefined,
      async () => ({ apps: rawApps }),
      undefined,
      async () => extended
    );

    const report = await mgr.getDebloatInventory();
    expect(report.isAdmin).toBe(false);
    expect(report.accessNotes.length).toBe(3);

    const clipchamp = report.items.find((i) => i.catalogId === 'app.clipchamp');
    expect(clipchamp?.status).toBe('present');
    expect(clipchamp?.removableNow).toBe(true);
    expect(clipchamp?.presetTags).toContain('promotional');

    const recall = report.items.find((i) => i.catalogId === 'feat.recall');
    expect(recall?.status).toBe('requires-admin');
    expect(recall?.requiresAdmin).toBe(true);

    const openssh = report.items.find((i) => i.catalogId === 'feat.openssh-client');
    expect(openssh?.status).toBe('requires-admin');
  });

  it('protege Microsoft Store, WinGet, WindowsAppRuntime, Windows.Search e OneSync', async () => {
    const criticalNames = [
      'Microsoft.WindowsStore',
      'Microsoft.DesktopAppInstaller',
      'Microsoft.WindowsAppRuntime.1.5',
      'Microsoft.Winget.Source',
      'Microsoft.Windows.Search',
      'OneCoreUAP.OneSync',
      'Microsoft.WindowsTerminal'
    ];

    for (const name of criticalNames) {
      expect(evaluateAppProtection(name, 'store-appx').protected).toBe(true);
    }

    const rawApps: RawInstalledApp[] = criticalNames.map((name) => ({
      name,
      displayName: name,
      publisher: 'Microsoft',
      version: '1.0.0',
      category: 'store-appx',
      packageFullName: `${name}_1.0.0_x64__8wekyb3d8bbwe`
    }));

    const mgr = new AppsManager(
      undefined,
      async () => ({ apps: rawApps }),
      undefined,
      async () => ({
        isAdmin: true,
        provisionedAccessible: true,
        provisionedError: null,
        provisioned: [],
        optionalFeaturesAccessible: true,
        optionalFeaturesError: null,
        optionalFeatures: [],
        capabilitiesAccessible: true,
        capabilitiesError: null,
        capabilities: []
      })
    );

    const report = await mgr.getDebloatInventory();
    for (const name of criticalNames) {
      const item = report.items.find((i) => i.systemIdentifier === name);
      expect(item?.protected).toBe(true);
      expect(item?.status).toBe('protected');
      expect(item?.removableNow).toBe(false);
    }
  });

  it('sinaliza ação individual e dependências para OneDrive, Office Win32 e XboxIdentityProvider', async () => {
    const rawApps: RawInstalledApp[] = [
      {
        name: 'OneDriveSetup',
        displayName: 'Microsoft OneDrive',
        publisher: 'Microsoft Corporation',
        version: '24.180.0',
        category: 'win32',
        packageFullName: null,
        installScope: 'Usuário'
      },
      {
        name: 'O365ProPlusRetail',
        displayName: 'Microsoft 365 Apps for enterprise',
        publisher: 'Microsoft Corporation',
        version: '16.0.17928',
        category: 'win32',
        packageFullName: null,
        installScope: 'Sistema'
      },
      {
        name: 'Microsoft.XboxIdentityProvider',
        displayName: 'Xbox Identity Provider',
        publisher: 'Microsoft',
        version: '12.115.0',
        category: 'store-appx',
        packageFullName: 'Microsoft.XboxIdentityProvider_12.115.0_x64__8wekyb3d8bbwe'
      }
    ];

    const mgr = new AppsManager(
      undefined,
      async () => ({ apps: rawApps }),
      undefined,
      async () => ({
        isAdmin: true,
        provisionedAccessible: true,
        provisionedError: null,
        provisioned: [],
        optionalFeaturesAccessible: true,
        optionalFeaturesError: null,
        optionalFeatures: [],
        capabilitiesAccessible: true,
        capabilitiesError: null,
        capabilities: []
      })
    );

    const report = await mgr.getDebloatInventory();
    const onedrive = report.items.find((i) => i.catalogId === 'prod.onedrive');
    expect(onedrive?.scope).toBe('win32');
    expect(onedrive?.requiresIndividualAction).toBe(true);
    expect(onedrive?.removableNow).toBe(false);
    expect(onedrive?.dependenciesNote).toContain('Known Folder Move');

    const office = report.items.find((i) => i.catalogId === 'prod.office-suite');
    expect(office?.scope).toBe('win32');
    expect(office?.removableNow).toBe(false);

    const xboxId = report.items.find((i) => i.catalogId === 'media.xbox-identity');
    expect(xboxId?.requiresIndividualAction).toBe(true);
    expect(xboxId?.risk).toBe('high');
    expect(xboxId?.dependenciesNote).toContain('Game Pass');
  });

  it('classifica componentes ausentes e descontinuados (WordPad, Cortana, Recall) com transparência', async () => {
    const mgr = new AppsManager(
      undefined,
      async () => ({ apps: [] }),
      undefined,
      async () => ({
        isAdmin: true,
        provisionedAccessible: true,
        provisionedError: null,
        provisioned: [],
        optionalFeaturesAccessible: true,
        optionalFeaturesError: null,
        optionalFeatures: [],
        capabilitiesAccessible: true,
        capabilitiesError: null,
        capabilities: []
      })
    );

    const report = await mgr.getDebloatInventory();
    expect(report.items.find((i) => i.catalogId === 'app.wordpad')?.status).toBe('deprecated');
    expect(report.items.find((i) => i.catalogId === 'app.cortana')?.status).toBe('deprecated');
    expect(report.items.find((i) => i.catalogId === 'feat.recall')?.status).toBe('absent');
    expect(DEBLOAT_CATALOG.length).toBeGreaterThanOrEqual(55);
  });

  it('matchers do catálogo identificam corretamente por identidade técnica', () => {
    expect(matchDebloatCatalogByAppx('Microsoft.BingNews')?.id).toBe('app.bing-news');
    expect(matchDebloatCatalogByWin32('Microsoft OneDrive', 'OneDriveSetup')?.id).toBe('prod.onedrive');
    expect(matchDebloatCatalogByOptionalFeature('Recall')?.id).toBe('feat.recall');
    expect(matchDebloatCatalogByCapability('OpenSSH.Client~~~~0.0.1.0')?.id).toBe('feat.openssh-client');
  });
});
