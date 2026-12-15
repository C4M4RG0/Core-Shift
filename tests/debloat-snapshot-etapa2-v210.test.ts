import { describe, expect, it } from 'vitest';
import { CoreDatabase, LATEST_SCHEMA_VERSION } from '@core/storage/database';
import { AppsManager, type RawDebloatExtendedInventory, type RawInstalledApp } from '@core/windows-mgmt/apps-manager';
import { DEBLOAT_CATALOG, resolveCatalogMsStoreEntry } from '@core/windows-mgmt/debloat-catalog';
import {
  classifyDebloatRestoration,
  DebloatSnapshotService
} from '@core/windows-mgmt/debloat-snapshot-service';

describe('v2.1.0 Etapa 2 — Snapshot e classe de restauração do Debloat', () => {
  it('classifica corretamente todos os escopos e combinações de restauração', () => {
    // 1. Optional feature com payload no disco -> local
    const optLocal = classifyDebloatRestoration({
      scope: 'optional-feature',
      systemIdentifier: 'MicrosoftWindowsPowerShellV2',
      payloadPresentOnDisk: true
    });
    expect(optLocal.restorationClass).toBe('local');
    expect(optLocal.kind).toBe('dism-enable-feature');
    expect(optLocal.commandPreview).toBe(
      'DISM /Online /Enable-Feature /FeatureName:MicrosoftWindowsPowerShellV2 /All /NoRestart'
    );
    expect(optLocal.requiresInternet).toBe(false);

    // 2. Optional feature sem payload no disco -> manual (nunca local)
    const optNoPayload = classifyDebloatRestoration({
      scope: 'optional-feature',
      systemIdentifier: 'MicrosoftWindowsPowerShellV2',
      payloadPresentOnDisk: false
    });
    expect(optNoPayload.restorationClass).toBe('manual');
    expect(optNoPayload.kind).toBe('manual-guide');
    expect(optNoPayload.commandPreview).toBeNull();

    // 3. App do usuário com cópia no disco (provisionado ou outro usuário) -> local
    const appxLocal = classifyDebloatRestoration({
      scope: 'appx-user',
      systemIdentifier: 'Microsoft.WindowsCalculator',
      installLocation: 'C:\\Program Files\\WindowsApps\\Microsoft.WindowsCalculator_11.2405.2.0_x64__8wekyb3d8bbwe',
      isProvisionedOrOtherUser: true,
      msStoreId: '9WZDNCRFHVN5'
    });
    expect(appxLocal.restorationClass).toBe('local');
    expect(appxLocal.kind).toBe('appx-register-manifest');
    expect(appxLocal.commandPreview).toBe(
      'Add-AppxPackage -Register "C:\\Program Files\\WindowsApps\\Microsoft.WindowsCalculator_11.2405.2.0_x64__8wekyb3d8bbwe\\AppxManifest.xml" -DisableDevelopmentMode'
    );
    expect(appxLocal.requiresInternet).toBe(false);

    // 4. App do usuário sem cópia no disco, com ID confirmado na Store -> internet
    const appxInternet = classifyDebloatRestoration({
      scope: 'appx-user',
      systemIdentifier: 'Clipchamp.Clipchamp',
      installLocation: 'C:\\Program Files\\WindowsApps\\Clipchamp.Clipchamp_3.0.0.0_x64__yxz26nhyzhsrt',
      isProvisionedOrOtherUser: false,
      msStoreId: '9P1J8S7CCWWT',
      msStoreEvidence: 'https://apps.microsoft.com/detail/9p1j8s7ccwwt'
    });
    expect(appxInternet.restorationClass).toBe('internet');
    expect(appxInternet.kind).toBe('winget-msstore');
    expect(appxInternet.commandPreview).toBe('winget install --id 9P1J8S7CCWWT --source msstore');
    expect(appxInternet.requiresInternet).toBe(true);

    // 5. App do usuário sem cópia no disco e sem ID na Store -> manual
    const appxNoStore = classifyDebloatRestoration({
      scope: 'appx-user',
      systemIdentifier: 'Contoso.CustomApp',
      installLocation: null,
      isProvisionedOrOtherUser: false,
      msStoreId: null
    });
    expect(appxNoStore.restorationClass).toBe('manual');
    expect(appxNoStore.kind).toBe('manual-guide');

    // 6. App descontinuado -> manual mesmo se houver msStoreId
    const appxDeprecated = classifyDebloatRestoration({
      scope: 'appx-user',
      systemIdentifier: 'Microsoft.MSPaint',
      isProvisionedOrOtherUser: false,
      msStoreId: '9NBLGGH5FV99',
      deprecatedInModernWin11: true
    });
    expect(appxDeprecated.restorationClass).toBe('manual');

    // 7. Pacote provisionado com ID da Store -> internet; sem ID -> manual
    const provInternet = classifyDebloatRestoration({
      scope: 'appx-provisioned',
      systemIdentifier: 'Microsoft.BingWeather',
      msStoreId: '9WZDNCRFJ3Q2'
    });
    expect(provInternet.restorationClass).toBe('internet');
    expect(provInternet.commandPreview).toBe('winget install --id 9WZDNCRFJ3Q2 --source msstore');

    const provManual = classifyDebloatRestoration({
      scope: 'appx-provisioned',
      systemIdentifier: 'Vendor.OEMPromo',
      msStoreId: null
    });
    expect(provManual.restorationClass).toBe('manual');

    // 8. Capability -> internet via DISM /Add-Capability
    const capInternet = classifyDebloatRestoration({
      scope: 'capability',
      systemIdentifier: 'MathRecognizer~~~~0.0.1.0'
    });
    expect(capInternet.restorationClass).toBe('internet');
    expect(capInternet.kind).toBe('dism-add-capability');
    expect(capInternet.commandPreview).toBe('DISM /Online /Add-Capability /CapabilityName:MathRecognizer~~~~0.0.1.0');
    expect(capInternet.requiresAdmin).toBe(true);
    expect(capInternet.requiresInternet).toBe(true);

    // 9. Win32 -> sempre manual
    const win32Manual = classifyDebloatRestoration({
      scope: 'win32',
      systemIdentifier: 'Microsoft OneDrive'
    });
    expect(win32Manual.restorationClass).toBe('manual');
    expect(win32Manual.kind).toBe('manual-guide');
  });

  it('catálogo Debloat só inclui IDs da Store com evidência oficial e formato válido', () => {
    let confirmedCount = 0;
    for (const entry of DEBLOAT_CATALOG) {
      if (entry.msStoreId) {
        expect(entry.msStoreId).toMatch(/^[A-Z0-9]{12}$/);
        expect(entry.msStoreEvidence).toMatch(/^https:\/\/apps\.microsoft\.com\/detail\//);
        expect(entry.deprecatedInModernWin11).not.toBe(true);
        confirmedCount += 1;
      }
      if (entry.msStoreIdsByAppx) {
        for (const info of Object.values(entry.msStoreIdsByAppx)) {
          expect(info.msStoreId).toMatch(/^[A-Z0-9]{12}$/);
          expect(info.evidence).toMatch(/^https:\/\/apps\.microsoft\.com\/detail\//);
          confirmedCount += 1;
        }
      }
    }
    expect(confirmedCount).toBeGreaterThanOrEqual(20);

    const xboxEntry = DEBLOAT_CATALOG.find((e) => e.id === 'media.xbox-apps') ?? null;
    expect(resolveCatalogMsStoreEntry(xboxEntry, 'Microsoft.GamingApp')?.msStoreId).toBe('9MV0B5HZVK9Z');
    expect(resolveCatalogMsStoreEntry(xboxEntry, 'Microsoft.XboxGamingOverlay')?.msStoreId).toBe('9NZKPSTSNW4P');
    expect(resolveCatalogMsStoreEntry(xboxEntry, 'Microsoft.Xbox.TCUI')).toBeNull();
  });

  it('migração SQLite v10 cria debloat_snapshots e valida integridade SHA-256', () => {
    const db = new CoreDatabase(':memory:');
    try {
      expect(db.isAvailable).toBe(true);
      expect(db.schemaVersion).toBeGreaterThanOrEqual(10);
      expect(LATEST_SCHEMA_VERSION).toBeGreaterThanOrEqual(10);

      const svc = new DebloatSnapshotService(db);
      const recipe = classifyDebloatRestoration({
        scope: 'optional-feature',
        systemIdentifier: 'MicrosoftWindowsPowerShellV2',
        payloadPresentOnDisk: true
      });

      const created = svc.createSnapshot('Debloat (Admin): PowerShell 2.0', 'elevated', [
        {
          id: 'optional-feature:MicrosoftWindowsPowerShellV2',
          scope: 'optional-feature',
          systemIdentifier: 'MicrosoftWindowsPowerShellV2',
          targetId: 'MicrosoftWindowsPowerShellV2',
          displayName: 'Windows PowerShell 2.0 (Legado)',
          publisher: 'Microsoft Windows',
          version: null,
          stateBefore: 'Enabled',
          packageFullName: null,
          packageFamilyName: null,
          installLocation: null,
          isProvisionedOrOtherUser: false,
          featureState: 'Enabled',
          payloadPresentOnDisk: true,
          capabilityState: null,
          restorationClass: recipe.restorationClass,
          restorationRecipe: recipe,
          restoredAt: null,
          restoreNote: null
        }
      ]);

      expect(created.integrityOk).toBe(true);
      expect(created.itemCount).toBe(1);
      expect(created.restoredCount).toBe(0);

      const fetched = svc.getSnapshot(created.id);
      expect(fetched).not.toBeNull();
      expect(fetched?.integrityOk).toBe(true);
      expect(fetched?.sha256).toBe(created.sha256);

      // Adulteração mantendo o hash antigo -> integrityOk deve ser false
      const tampered = { ...created.payload, label: 'Adulterado' };
      db.updateDebloatSnapshotPayload(created.id, tampered, created.sha256);
      const afterTamper = svc.getSnapshot(created.id);
      expect(afterTamper?.integrityOk).toBe(false);
    } finally {
      db.close();
    }
  });

  it('AppsManager grava snapshot antes de remover e bloqueia remoção quando gravação falha', async () => {
    const rawApps: RawInstalledApp[] = [
      {
        name: 'Microsoft.WindowsCalculator',
        displayName: 'Calculadora',
        publisher: 'CN=Microsoft Corporation',
        publisherDisplayName: 'Microsoft Corporation',
        version: '11.2405.2.0',
        category: 'store-appx',
        packageFullName: 'Microsoft.WindowsCalculator_11.2405.2.0_x64__8wekyb3d8bbwe',
        packageFamilyName: 'Microsoft.WindowsCalculator_8wekyb3d8bbwe',
        installLocation: 'C:\\Program Files\\WindowsApps\\Microsoft.WindowsCalculator_11.2405.2.0_x64__8wekyb3d8bbwe',
        signatureKind: 'Store'
      },
      {
        name: 'Clipchamp.Clipchamp',
        displayName: 'Microsoft Clipchamp',
        publisher: 'CN=Microsoft Corporation',
        publisherDisplayName: 'Microsoft Corporation',
        version: '3.0.1.0',
        category: 'store-appx',
        packageFullName: 'Clipchamp.Clipchamp_3.0.1.0_x64__yxz26nhyzhsrt',
        packageFamilyName: 'Clipchamp.Clipchamp_yxz26nhyzhsrt',
        installLocation: 'C:\\Program Files\\WindowsApps\\Clipchamp.Clipchamp_3.0.1.0_x64__yxz26nhyzhsrt',
        signatureKind: 'Store'
      }
    ];

    const rawExtended: RawDebloatExtendedInventory = {
      isAdmin: true,
      provisionedAccessible: true,
      provisionedError: null,
      provisioned: [
        {
          displayName: 'Microsoft.WindowsCalculator',
          packageName: 'Microsoft.WindowsCalculator_11.2405.2.0_neutral_~_8wekyb3d8bbwe',
          version: '11.2405.2.0',
          architecture: 'neutral'
        }
      ],
      optionalFeaturesAccessible: true,
      optionalFeaturesError: null,
      optionalFeatures: [
        { featureName: 'MicrosoftWindowsPowerShellV2', state: 'Enabled' },
        { featureName: 'Recall', state: 'DisabledWithPayloadRemoved' }
      ],
      capabilitiesAccessible: true,
      capabilitiesError: null,
      capabilities: [{ name: 'MathRecognizer~~~~0.0.1.0', state: 'Installed' }]
    };

    // Parte A: fluxo bem-sucedido grava snapshot antes de cada remoção
    const db = new CoreDatabase(':memory:');
    try {
      const snapService = new DebloatSnapshotService(db);
      const callOrder: string[] = [];
      const origCreate = snapService.createSnapshot.bind(snapService);
      snapService.createSnapshot = (...args) => {
        callOrder.push(`snapshot:${args[1]}`);
        return origCreate(...args);
      };

      const mgr = new AppsManager(
        undefined,
        async () => ({ apps: rawApps }),
        undefined,
        async () => rawExtended,
        async (pkg) => {
          callOrder.push(`removeAppx:${pkg}`);
          return { exitCode: 0, stderr: '' };
        },
        async (args) => {
          callOrder.push(`dism:${args.join(' ')}`);
          return { exitCode: 0, stdout: '', stderr: '' };
        },
        snapService
      );

      const inv = await mgr.getDebloatInventory();
      const calc = inv.items.find((i) => i.scope === 'appx-user' && i.systemIdentifier === 'Microsoft.WindowsCalculator');
      const clip = inv.items.find((i) => i.scope === 'appx-user' && i.systemIdentifier === 'Clipchamp.Clipchamp');
      const ps2 = inv.items.find(
        (i) => i.scope === 'optional-feature' && i.systemIdentifier === 'MicrosoftWindowsPowerShellV2'
      );
      const recall = inv.items.find((i) => i.scope === 'optional-feature' && i.systemIdentifier === 'Recall');
      const math = inv.items.find(
        (i) => i.scope === 'capability' && i.systemIdentifier === 'MathRecognizer~~~~0.0.1.0'
      );

      expect(calc?.restorationClass).toBe('local');
      expect(clip?.restorationClass).toBe('internet');
      expect(ps2?.restorationClass).toBe('local');
      expect(recall?.restorationClass).toBe('manual');
      expect(math?.restorationClass).toBe('internet');

      // 1. Remoção individual Appx
      await mgr.removeAppx('Microsoft.WindowsCalculator', rawApps[0]!.packageFullName!);
      expect(callOrder.slice(0, 2)).toEqual([
        'snapshot:single',
        `removeAppx:${rawApps[0]!.packageFullName!}`
      ]);

      // 2. Remoção elevada (optional feature)
      await mgr.removeElevatedDebloatItem(
        'optional-feature',
        'MicrosoftWindowsPowerShellV2',
        'MicrosoftWindowsPowerShellV2'
      );
      expect(callOrder[2]).toBe('snapshot:elevated');
      expect(callOrder[3]).toContain('dism:/Online /Disable-Feature');

      const allSnaps = snapService.listSnapshots();
      expect(allSnaps).toHaveLength(2);
      expect(allSnaps.every((s) => s.integrityOk)).toBe(true);

      const singleRecord = snapService.getSnapshot(allSnaps.find((s) => s.trigger === 'single')!.id);
      expect(singleRecord?.payload.items[0]?.installLocation).toBe(rawApps[0]!.installLocation);
      expect(singleRecord?.payload.items[0]?.isProvisionedOrOtherUser).toBe(true);
      expect(singleRecord?.payload.items[0]?.restorationClass).toBe('local');
    } finally {
      db.close();
    }

    // Parte B: quando gravação do snapshot falha, NENHUMA remoção é executada
    const closedDb = new CoreDatabase(':memory:');
    closedDb.close();
    const failingSnapService = new DebloatSnapshotService(closedDb);

    let appxCalls = 0;
    let dismCalls = 0;
    const blockedMgr = new AppsManager(
      undefined,
      async () => ({ apps: rawApps }),
      undefined,
      async () => rawExtended,
      async () => {
        appxCalls += 1;
        return { exitCode: 0, stderr: '' };
      },
      async () => {
        dismCalls += 1;
        return { exitCode: 0, stdout: '', stderr: '' };
      },
      failingSnapService
    );

    await expect(
      blockedMgr.removeAppx('Clipchamp.Clipchamp', rawApps[1]!.packageFullName!)
    ).rejects.toThrow(/Remoção bloqueada/i);

    expect(() =>
      blockedMgr.startDebloatBatch([
        {
          name: 'Clipchamp.Clipchamp',
          packageFullName: rawApps[1]!.packageFullName!,
          displayName: 'Microsoft Clipchamp'
        }
      ])
    ).toThrow(/Remoção bloqueada/i);

    await expect(
      blockedMgr.removeElevatedDebloatItem(
        'optional-feature',
        'MicrosoftWindowsPowerShellV2',
        'MicrosoftWindowsPowerShellV2'
      )
    ).rejects.toThrow(/Remoção bloqueada/i);

    expect(appxCalls).toBe(0);
    expect(dismCalls).toBe(0);
  });
});
