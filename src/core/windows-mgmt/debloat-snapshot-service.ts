import { createHash, randomUUID } from 'node:crypto';
import type { CoreDatabase } from '@core/storage/database';
import type { AppLogger } from '@core/storage/logger';
import type {
  DebloatRestorationRecipe,
  DebloatSnapshotItem,
  DebloatSnapshotPayload,
  DebloatSnapshotRecord,
  DebloatSnapshotSummary,
  DebloatSnapshotTrigger
} from '@shared/types/debloat-backup';
import type { DebloatScope } from '@shared/types/management';

export interface ClassifyDebloatRestorationInput {
  scope: DebloatScope;
  systemIdentifier: string;
  installLocation?: string | null;
  isProvisionedOrOtherUser?: boolean;
  payloadPresentOnDisk?: boolean | null;
  msStoreId?: string | null;
  msStoreEvidence?: string | null;
  deprecatedInModernWin11?: boolean;
  reinstallGuide?: string | null;
}

function buildManifestPath(installLocation: string): string {
  const trimmed = installLocation.trim().replace(/[\\/]+$/, '');
  return `${trimmed}\\AppxManifest.xml`;
}

/**
 * Classifica como um item do Debloat pode ser restaurado após remoção:
 * - `local`: restauração local sem internet (DISM /Enable-Feature com payload no disco ou Add-AppxPackage -Register)
 * - `internet`: reinstalação pela internet (winget --source msstore com ID confirmado ou DISM /Add-Capability)
 * - `manual`: sem restauração automática (Win32, app sem ID confirmado na Store, app descontinuado ou recurso sem payload)
 */
export function classifyDebloatRestoration(input: ClassifyDebloatRestorationInput): DebloatRestorationRecipe {
  const manualGuide =
    input.reinstallGuide?.trim() ||
    'Sem restauração automática. Reinstale pelo instalador oficial ou pela Microsoft Store quando disponível.';

  if (input.scope === 'optional-feature') {
    if (input.payloadPresentOnDisk === false) {
      return {
        kind: 'manual-guide',
        restorationClass: 'manual',
        summary: 'Sem restauração automática: o conteúdo deste recurso foi removido do disco.',
        commandPreview: null,
        requiresAdmin: true,
        requiresInternet: false,
        manualGuide
      };
    }

    const featureName = input.systemIdentifier.trim();
    return {
      kind: 'dism-enable-feature',
      restorationClass: 'local',
      summary: 'Restauração local (sem internet) reativando o recurso opcional via DISM.',
      commandPreview: `DISM /Online /Enable-Feature /FeatureName:${featureName} /All /NoRestart`,
      requiresAdmin: true,
      requiresInternet: false,
      featureName
    };
  }

  if (input.scope === 'appx-user') {
    const cleanLocation = input.installLocation?.trim() ?? '';
    if (cleanLocation && input.isProvisionedOrOtherUser === true) {
      const manifestPath = buildManifestPath(cleanLocation);
      return {
        kind: 'appx-register-manifest',
        restorationClass: 'local',
        summary: 'Restauração local (sem internet) registrando novamente o pacote já presente no disco.',
        commandPreview: `Add-AppxPackage -Register "${manifestPath}" -DisableDevelopmentMode`,
        requiresAdmin: false,
        requiresInternet: false,
        manifestPath
      };
    }

    const storeId = input.msStoreId?.trim();
    if (storeId && !input.deprecatedInModernWin11) {
      return {
        kind: 'winget-msstore',
        restorationClass: 'internet',
        summary: `Reinstalação pela internet via Microsoft Store (winget, ID ${storeId}).`,
        commandPreview: `winget install --id ${storeId} --source msstore`,
        requiresAdmin: false,
        requiresInternet: true,
        msStoreId: storeId,
        msStoreEvidence: input.msStoreEvidence ?? undefined
      };
    }

    return {
      kind: 'manual-guide',
      restorationClass: 'manual',
      summary: input.deprecatedInModernWin11
        ? 'Sem restauração automática: aplicativo descontinuado ou retirado da Microsoft Store.'
        : 'Sem restauração automática: pacote sem cópia local e sem ID confirmado na Microsoft Store.',
      commandPreview: null,
      requiresAdmin: false,
      requiresInternet: false,
      manualGuide
    };
  }

  if (input.scope === 'appx-provisioned') {
    const storeId = input.msStoreId?.trim();
    if (storeId && !input.deprecatedInModernWin11) {
      return {
        kind: 'winget-msstore',
        restorationClass: 'internet',
        summary: `Reinstalação pela internet via Microsoft Store (winget, ID ${storeId}).`,
        commandPreview: `winget install --id ${storeId} --source msstore`,
        requiresAdmin: false,
        requiresInternet: true,
        msStoreId: storeId,
        msStoreEvidence: input.msStoreEvidence ?? undefined
      };
    }

    return {
      kind: 'manual-guide',
      restorationClass: 'manual',
      summary: input.deprecatedInModernWin11
        ? 'Sem restauração automática: pacote provisionado descontinuado em builds modernos.'
        : 'Sem restauração automática: pacote provisionado sem ID confirmado na Microsoft Store.',
      commandPreview: null,
      requiresAdmin: false,
      requiresInternet: false,
      manualGuide
    };
  }

  if (input.scope === 'capability') {
    const capabilityName = input.systemIdentifier.trim();
    return {
      kind: 'dism-add-capability',
      restorationClass: 'internet',
      summary: 'Reinstalação pela internet baixando a capacidade pelo Windows Update via DISM.',
      commandPreview: `DISM /Online /Add-Capability /CapabilityName:${capabilityName}`,
      requiresAdmin: true,
      requiresInternet: true,
      capabilityName
    };
  }

  return {
    kind: 'manual-guide',
    restorationClass: 'manual',
    summary: 'Sem restauração automática: reinstale pelo instalador oficial do fabricante.',
    commandPreview: null,
    requiresAdmin: false,
    requiresInternet: false,
    manualGuide
  };
}

export function computeDebloatSnapshotHash(payload: DebloatSnapshotPayload): string {
  return createHash('sha256').update(JSON.stringify(payload), 'utf8').digest('hex');
}

export class DebloatSnapshotService {
  constructor(
    private readonly db: CoreDatabase,
    private readonly logger?: AppLogger
  ) {}

  createSnapshot(
    label: string,
    trigger: DebloatSnapshotTrigger,
    items: DebloatSnapshotItem[]
  ): DebloatSnapshotRecord {
    if (items.length === 0) {
      throw new Error('Snapshot de Debloat exige ao menos um item.');
    }
    const id = `debloat-snap-${randomUUID()}`;
    const createdAt = Date.now();
    const payload: DebloatSnapshotPayload = {
      schemaVersion: 1,
      createdAt,
      label,
      trigger,
      items
    };
    const sha256 = computeDebloatSnapshotHash(payload);
    this.db.insertDebloatSnapshot(id, createdAt, label, trigger, payload, sha256);
    this.logger?.info('debloat', `Snapshot de Debloat gravado (${id})`, {
      label,
      trigger,
      items: items.length,
      sha256: sha256.slice(0, 16)
    });
    return {
      id,
      createdAt,
      label,
      trigger,
      itemCount: items.length,
      restoredCount: items.filter((i) => i.restoredAt !== null).length,
      sha256,
      integrityOk: true,
      payload
    };
  }

  listSnapshots(limit = 100): DebloatSnapshotSummary[] {
    const rows = this.db.listDebloatSnapshotsRaw(limit);
    const out: DebloatSnapshotSummary[] = [];
    for (const row of rows) {
      try {
        const payload = JSON.parse(row.payload_json) as DebloatSnapshotPayload;
        const expectedHash = computeDebloatSnapshotHash(payload);
        out.push({
          id: row.id,
          createdAt: row.created_at,
          label: row.label,
          trigger: row.trigger_kind,
          itemCount: payload.items.length,
          restoredCount: payload.items.filter((i) => i.restoredAt !== null).length,
          sha256: row.sha256,
          integrityOk: expectedHash === row.sha256
        });
      } catch {
        out.push({
          id: row.id,
          createdAt: row.created_at,
          label: row.label,
          trigger: row.trigger_kind,
          itemCount: 0,
          restoredCount: 0,
          sha256: row.sha256,
          integrityOk: false
        });
      }
    }
    return out;
  }

  getSnapshot(id: string): DebloatSnapshotRecord | null {
    const row = this.db.getDebloatSnapshotRaw(id);
    if (!row) return null;
    try {
      const payload = JSON.parse(row.payload_json) as DebloatSnapshotPayload;
      const expectedHash = computeDebloatSnapshotHash(payload);
      return {
        id: row.id,
        createdAt: row.created_at,
        label: row.label,
        trigger: row.trigger_kind,
        itemCount: payload.items.length,
        restoredCount: payload.items.filter((i) => i.restoredAt !== null).length,
        sha256: row.sha256,
        integrityOk: expectedHash === row.sha256,
        payload
      };
    } catch {
      return null;
    }
  }

  markItemRestored(snapshotId: string, itemId: string, restoreNote?: string | null): DebloatSnapshotRecord | null {
    const existing = this.getSnapshot(snapshotId);
    if (!existing || !existing.integrityOk) return null;

    const updatedItems = existing.payload.items.map((item) =>
      item.id === itemId
        ? {
            ...item,
            restoredAt: Date.now(),
            restoreNote: restoreNote ?? item.restoreNote ?? null
          }
        : item
    );

    const updatedPayload: DebloatSnapshotPayload = {
      ...existing.payload,
      items: updatedItems
    };
    const sha256 = computeDebloatSnapshotHash(updatedPayload);
    this.db.updateDebloatSnapshotPayload(snapshotId, updatedPayload, sha256);

    return {
      ...existing,
      restoredCount: updatedItems.filter((i) => i.restoredAt !== null).length,
      sha256,
      integrityOk: true,
      payload: updatedPayload
    };
  }
}
