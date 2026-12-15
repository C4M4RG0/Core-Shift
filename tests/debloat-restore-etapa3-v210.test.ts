import { describe, expect, it } from 'vitest';
import { CoreDatabase } from '@core/storage/database';
import {
  classifyDebloatRestoration,
  DebloatSnapshotService
} from '@core/windows-mgmt/debloat-snapshot-service';
import { DebloatRestoreService } from '@core/windows-mgmt/debloat-restore-service';
import type { WinGetAdapter } from '@core/windows-mgmt/winget-adapter';
import { WinGetQueueLock } from '@core/windows-mgmt/winget-lock';
import { debloatSnapshotRestoreArgsSchema } from '@shared/schemas/ipc';
import type { DebloatRestoreQueueState, DebloatSnapshotItem } from '@shared/types/debloat-backup';

function waitRestoreDone(
  svc: DebloatRestoreService,
  params: { snapshotId: string; itemId?: string; confirmed: true; acceptMsStoreTerms?: boolean }
): Promise<DebloatRestoreQueueState> {
  return new Promise((resolve) => {
    svc.startRestore(params, (finalState) => resolve(finalState));
  });
}

function makeItem(partial: {
  id: string;
  scope: DebloatSnapshotItem['scope'];
  systemIdentifier: string;
  targetId: string;
  displayName: string;
  installLocation?: string | null;
  isProvisionedOrOtherUser?: boolean;
  payloadPresentOnDisk?: boolean | null;
  msStoreId?: string | null;
  reinstallGuide?: string | null;
}): DebloatSnapshotItem {
  const recipe = classifyDebloatRestoration({
    scope: partial.scope,
    systemIdentifier: partial.systemIdentifier,
    installLocation: partial.installLocation ?? null,
    isProvisionedOrOtherUser: partial.isProvisionedOrOtherUser ?? false,
    payloadPresentOnDisk: partial.payloadPresentOnDisk ?? null,
    msStoreId: partial.msStoreId ?? null,
    reinstallGuide: partial.reinstallGuide ?? null
  });
  return {
    id: partial.id,
    scope: partial.scope,
    systemIdentifier: partial.systemIdentifier,
    targetId: partial.targetId,
    displayName: partial.displayName,
    publisher: 'Microsoft Corporation',
    version: '1.0.0.0',
    stateBefore: partial.scope === 'optional-feature' ? 'Enabled' : 'Installed',
    packageFullName: partial.scope.startsWith('appx') ? partial.targetId : null,
    packageFamilyName: null,
    installLocation: partial.installLocation ?? null,
    isProvisionedOrOtherUser: Boolean(partial.isProvisionedOrOtherUser),
    featureState: partial.scope === 'optional-feature' ? 'Enabled' : null,
    payloadPresentOnDisk: partial.payloadPresentOnDisk ?? null,
    capabilityState: partial.scope === 'capability' ? 'Installed' : null,
    restorationClass: recipe.restorationClass,
    restorationRecipe: recipe,
    restoredAt: null,
    restoreNote: null
  };
}

function makeMockWinGet(calls: Array<{ id: string; source: string; accepted?: boolean }>): WinGetAdapter {
  return {
    checkAvailability: async () => ({ available: true, version: '1.9.0' }),
    isPackageInstalled: async () => ({ state: 'installed', version: '1.0' }),
    checkPackageAvailable: async () => ({ state: 'available', version: '1.0' }),
    installPackage: async (id, source, _onProgress, opts) => {
      calls.push({ id, source, accepted: opts?.acceptSourceAgreements });
      return { exitCode: 0, stdout: 'Successfully installed', stderr: '' };
    }
  };
}

describe('v2.1.0 Etapa 3 — Restauração do Debloat pelo Histórico', () => {
  it('IPC rejeita campos extras vindos do renderer, confirmed != true e snapshotId inválido', () => {
    expect(
      debloatSnapshotRestoreArgsSchema.safeParse({
        snapshotId: 'debloat-snap-1234',
        confirmed: true
      }).success
    ).toBe(true);

    // Rejeita identificadores/comandos extras enviados pelo renderer
    expect(
      debloatSnapshotRestoreArgsSchema.safeParse({
        snapshotId: 'debloat-snap-1234',
        confirmed: true,
        featureName: 'WindowsMediaPlayer'
      }).success
    ).toBe(false);

    expect(
      debloatSnapshotRestoreArgsSchema.safeParse({
        snapshotId: 'debloat-snap-1234',
        confirmed: true,
        msStoreId: '9P1J8S7CCWWT'
      }).success
    ).toBe(false);

    // Rejeita sem confirmação explícita
    expect(
      debloatSnapshotRestoreArgsSchema.safeParse({
        snapshotId: 'debloat-snap-1234',
        confirmed: false
      }).success
    ).toBe(false);

    // Rejeita snapshotId malformado
    expect(
      debloatSnapshotRestoreArgsSchema.safeParse({
        snapshotId: 'qualquer-coisa; calc.exe',
        confirmed: true
      }).success
    ).toBe(false);
  });

  it('bloqueia restauração de snapshot com integridade SHA-256 inválida', () => {
    const db = new CoreDatabase(':memory:');
    try {
      const snaps = new DebloatSnapshotService(db);
      const item = makeItem({
        id: 'optional-feature:MicrosoftWindowsPowerShellV2',
        scope: 'optional-feature',
        systemIdentifier: 'MicrosoftWindowsPowerShellV2',
        targetId: 'MicrosoftWindowsPowerShellV2',
        displayName: 'PowerShell 2.0',
        payloadPresentOnDisk: true
      });
      const created = snaps.createSnapshot('Debloat (Admin): PowerShell 2.0', 'elevated', [item]);
      // Adultera payload mantendo SHA antigo
      db.updateDebloatSnapshotPayload(created.id, { ...created.payload, label: 'Adulterado' }, created.sha256);

      let dismCalls = 0;
      const restore = new DebloatRestoreService(
        snaps,
        async () => ({ present: false, detail: 'Desativado' }),
        undefined,
        async () => {
          dismCalls += 1;
          return { exitCode: 0, stdout: '', stderr: '' };
        }
      );

      expect(() => restore.startRestore({ snapshotId: created.id, confirmed: true })).toThrow(
        /SNAPSHOT_INTEGRITY_INVALID/
      );
      expect(dismCalls).toBe(0);
    } finally {
      db.close();
    }
  });

  it('não usa a origem msstore sem aceite explícito registrado e usa corretamente após aceite', async () => {
    const db = new CoreDatabase(':memory:');
    try {
      const snaps = new DebloatSnapshotService(db);
      const clipchamp = makeItem({
        id: 'appx-user:Clipchamp.Clipchamp_3.0.1.0_x64__yxz26nhyzhsrt',
        scope: 'appx-user',
        systemIdentifier: 'Clipchamp.Clipchamp',
        targetId: 'Clipchamp.Clipchamp_3.0.1.0_x64__yxz26nhyzhsrt',
        displayName: 'Microsoft Clipchamp',
        msStoreId: '9P1J8S7CCWWT'
      });
      const created = snaps.createSnapshot('Debloat: Microsoft Clipchamp', 'single', [clipchamp]);

      const presentSet = new Set<string>();
      const wingetCalls: Array<{ id: string; source: string; accepted?: boolean }> = [];
      const lock = new WinGetQueueLock();

      const restore = new DebloatRestoreService(
        snaps,
        async (it) => ({
          present: presentSet.has(it.id),
          detail: presentSet.has(it.id) ? 'Instalado' : 'Ausente'
        }),
        undefined,
        undefined,
        undefined,
        {
          ...makeMockWinGet(wingetCalls),
          installPackage: async (id, source, _onP, opts) => {
            wingetCalls.push({ id, source, accepted: opts?.acceptSourceAgreements });
            presentSet.add(clipchamp.id);
            return { exitCode: 0, stdout: 'OK', stderr: '' };
          }
        },
        lock,
        false
      );

      // 1. Sem aceite -> bloqueado e winget NUNCA é chamado
      expect(restore.isMsStoreTermsAccepted()).toBe(false);
      expect(() => restore.startRestore({ snapshotId: created.id, confirmed: true })).toThrow(
        /MSSTORE_TERMS_REQUIRED/
      );
      expect(wingetCalls).toHaveLength(0);

      // 2. Com aceite explícito -> executa, confirma presença e libera lock
      const finalState = await waitRestoreDone(restore, {
        snapshotId: created.id,
        confirmed: true,
        acceptMsStoreTerms: true
      });
      expect(restore.isMsStoreTermsAccepted()).toBe(true);
      expect(wingetCalls).toEqual([{ id: '9P1J8S7CCWWT', source: 'msstore', accepted: true }]);
      expect(finalState.items[0]?.status).toBe('restored');
      expect(lock.isBusy()).toBe(false);

      const cmp = await restore.compareSnapshot(created.id);
      expect(cmp.items[0]?.currentState).toBe('restored');
    } finally {
      db.close();
    }
  });

  it('fila cobre sucesso, sucesso com reinício (DISM 3010), falha, item já presente, manual e parada depois do atual', async () => {
    const db = new CoreDatabase(':memory:');
    try {
      const snaps = new DebloatSnapshotService(db);
      const localAppx = makeItem({
        id: 'appx-user:Microsoft.WindowsCalculator_11.0_x64__8wekyb3d8bbwe',
        scope: 'appx-user',
        systemIdentifier: 'Microsoft.WindowsCalculator',
        targetId: 'Microsoft.WindowsCalculator_11.0_x64__8wekyb3d8bbwe',
        displayName: 'Calculadora',
        installLocation: 'C:\\Program Files\\WindowsApps\\Microsoft.WindowsCalculator_11.0_x64__8wekyb3d8bbwe',
        isProvisionedOrOtherUser: true
      });
      const optReboot = makeItem({
        id: 'optional-feature:MicrosoftWindowsPowerShellV2',
        scope: 'optional-feature',
        systemIdentifier: 'MicrosoftWindowsPowerShellV2',
        targetId: 'MicrosoftWindowsPowerShellV2',
        displayName: 'PowerShell 2.0',
        payloadPresentOnDisk: true
      });
      const capFail = makeItem({
        id: 'capability:MathRecognizer~~~~0.0.1.0',
        scope: 'capability',
        systemIdentifier: 'MathRecognizer~~~~0.0.1.0',
        targetId: 'MathRecognizer~~~~0.0.1.0',
        displayName: 'Painel de Entrada Matemática'
      });
      const alreadyThere = makeItem({
        id: 'appx-user:Microsoft.Paint_11.0_x64__8wekyb3d8bbwe',
        scope: 'appx-user',
        systemIdentifier: 'Microsoft.Paint',
        targetId: 'Microsoft.Paint_11.0_x64__8wekyb3d8bbwe',
        displayName: 'Paint',
        installLocation: 'C:\\Program Files\\WindowsApps\\Microsoft.Paint_11.0_x64__8wekyb3d8bbwe',
        isProvisionedOrOtherUser: true
      });
      const manualItem = makeItem({
        id: 'appx-user:Contoso.Manual_1.0_x64__abc',
        scope: 'appx-user',
        systemIdentifier: 'Contoso.Manual',
        targetId: 'Contoso.Manual_1.0_x64__abc',
        displayName: 'App Manual',
        reinstallGuide: 'Baixe no site oficial da Contoso.'
      });

      const created = snaps.createSnapshot('Debloat misto (5 itens)', 'batch', [
        localAppx,
        optReboot,
        capFail,
        alreadyThere,
        manualItem
      ]);

      const presentSet = new Set<string>([alreadyThere.id]);
      const restore = new DebloatRestoreService(
        snaps,
        async (it) => ({
          present: presentSet.has(it.id),
          detail: presentSet.has(it.id) ? 'Presente' : 'Ausente'
        }),
        undefined,
        async (args) => {
          if (args.includes('/Enable-Feature')) {
            return { exitCode: 3010, stdout: 'Reboot required', stderr: '' };
          }
          return { exitCode: 740, stdout: '', stderr: 'Elevation required (740)' };
        },
        async () => {
          presentSet.add(localAppx.id);
          return { exitCode: 0, stdout: '', stderr: '' };
        }
      );

      const res = await waitRestoreDone(restore, { snapshotId: created.id, confirmed: true });
      const byId = new Map(res.items.map((i) => [i.itemId, i]));

      expect(byId.get(localAppx.id)?.status).toBe('restored');
      expect(byId.get(optReboot.id)?.status).toBe('restored-reboot-required');
      expect(byId.get(optReboot.id)?.rebootRequired).toBe(true);
      expect(byId.get(capFail.id)?.status).toBe('failed');
      expect(byId.get(capFail.id)?.message).toMatch(/Administrador/i);
      expect(byId.get(alreadyThere.id)?.status).toBe('already-present');
      expect(byId.get(manualItem.id)?.status).toBe('manual-only');

      // Testa parada depois do item atual em uma nova fila
      const snap2 = snaps.createSnapshot('Debloat parada', 'batch', [localAppx, optReboot]);
      presentSet.clear();
      let stopRestoreSvc: DebloatRestoreService;
      stopRestoreSvc = new DebloatRestoreService(
        snaps,
        async (it) => ({ present: presentSet.has(it.id), detail: '' }),
        undefined,
        async () => ({ exitCode: 0, stdout: '', stderr: '' }),
        async () => {
          // Solicita parada enquanto o 1º item está executando
          stopRestoreSvc.stopAfterCurrent();
          presentSet.add(localAppx.id);
          return { exitCode: 0, stdout: '', stderr: '' };
        }
      );

      const stoppedRes = await waitRestoreDone(stopRestoreSvc, { snapshotId: snap2.id, confirmed: true });
      expect(stoppedRes.items[0]?.status).toBe('restored');
      expect(stoppedRes.items[1]?.status).toBe('not-started');
    } finally {
      db.close();
    }
  });
});
