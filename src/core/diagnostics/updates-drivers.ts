import { runScriptJson } from '@core/security/powershell';
import type { InventorySnapshotData } from '@shared/types/inventory';
import type { CoreDatabase } from '@core/storage/database';
import type { AppLogger } from '@core/storage/logger';
import type { ReliabilityService } from '@core/diagnostics/reliability';
import type { ReliabilityEvent } from '@shared/types/reliability';
import type {
  DriverInventoryEntry,
  DriverCaptureComparison,
  DriverVersionDiff,
  UpdateFailureProximity,
  UpdateInstallResult,
  UpdatesDriversReport,
  UpdatesDriversSourceStatus,
  WindowsUpdateEntry
} from '@shared/types/updates-drivers';
import { EXTERNAL_URL_ALLOWLIST } from '@shared/constants/app';

export interface RawUpdateEntry {
  title: string;
  description: string | null;
  kb: string | null;
  resultCode: number;
  installedAt: string | null;
  supportUrl: string | null;
  source: 'Windows Update Agent' | 'Win32_QuickFixEngineering';
}

export interface RawDriverEntry {
  deviceName: string;
  deviceClass: string | null;
  manufacturer: string | null;
  driverProvider: string | null;
  driverVersion: string | null;
  driverDate: string | null;
  infName: string | null;
  isSigned: boolean | null;
  pnpDeviceId: string | null;
}

export interface RawUpdatesDriversPayload {
  updates: RawUpdateEntry[];
  drivers: RawDriverEntry[];
  sources: UpdatesDriversSourceStatus[];
}

export type UpdatesDriversFetcher = (
  maxUpdates: number,
  maxDrivers: number
) => Promise<RawUpdatesDriversPayload>;

const defaultFetcher: UpdatesDriversFetcher = (maxUpdates, maxDrivers) =>
  runScriptJson<RawUpdatesDriversPayload>(
    'updates-drivers',
    { MaxUpdates: maxUpdates, MaxDrivers: maxDrivers },
    30000
  );

export class UpdatesDriversService {
  constructor(
    private readonly fetcher: UpdatesDriversFetcher = defaultFetcher,
    private readonly reliability?: ReliabilityService,
    private readonly db?: CoreDatabase,
    private readonly logger?: AppLogger
  ) {}

  async query(opts?: {
    maxUpdates?: number;
    maxDrivers?: number;
    failureWindowDays?: number;
  }): Promise<UpdatesDriversReport> {
    const maxUpdates = Math.min(Math.max(Math.trunc(opts?.maxUpdates ?? 80), 10), 200);
    const maxDrivers = Math.min(Math.max(Math.trunc(opts?.maxDrivers ?? 250), 20), 500);
    const failureDays = Math.min(Math.max(Math.trunc(opts?.failureWindowDays ?? 30), 1), 30);

    let raw: RawUpdatesDriversPayload;
    try {
      raw = await this.fetcher(maxUpdates, maxDrivers);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.logger?.warn('updates-drivers', 'Falha ao coletar atualizações e drivers', { error: msg });
      raw = {
        updates: [],
        drivers: [],
        sources: [
          {
            name: 'Atualizações e Drivers',
            status: 'unavailable',
            itemsRead: 0,
            detail: msg
          }
        ]
      };
    }

    const updates = normalizeUpdates(raw.updates ?? []);
    const drivers = normalizeDrivers(raw.drivers ?? []);

    // Cruza com a linha do tempo de falhas quando a Central de Confiabilidade estiver disponível
    let failureEvents: ReliabilityEvent[] = [];
    if (this.reliability) {
      try {
        const rel = await this.reliability.query({ days: failureDays, page: 1, pageSize: 100 });
        failureEvents = rel.events;
      } catch {
        // Nunca derrubar a tela de atualizações se a consulta de falhas falhar
      }
    }

    const proximities = findUpdateFailureProximities(updates, failureEvents, 72);

    return {
      collectedAt: Date.now(),
      updates,
      drivers,
      proximities,
      sources: raw.sources ?? [],
      counts: {
        updatesTotal: updates.length,
        updatesFailed: updates.filter((u) => u.result === 'failed').length,
        driversTotal: drivers.length,
        proximitiesTotal: proximities.length
      }
    };
  }

  /**
   * Coleta somente a lista de drivers para enriquecer capturas de inventário.
   * Lança quando o Windows não respondeu: lista vazia faria a comparação mostrar remoções falsas.
   */
  async fetchDriversOnly(maxDrivers = 250): Promise<DriverInventoryEntry[]> {
    const raw = await this.fetcher(10, maxDrivers);
    const drivers = normalizeDrivers(raw.drivers ?? []);
    if (drivers.length === 0) throw new Error('O Windows não informou a lista de drivers.');
    return drivers;
  }

  compareCaptureDrivers(fromId: string, toId: string): DriverCaptureComparison {
    if (!this.db) throw new Error('Banco de dados indisponível para comparar capturas.');
    const fromRec = this.db.getInventoryCapture(fromId);
    const toRec = this.db.getInventoryCapture(toId);
    if (!fromRec || !toRec) {
      throw new Error('Uma ou ambas as capturas selecionadas não foram encontradas.');
    }

    // Só compara listas do mesmo tipo: a completa com a completa, ou as placas de vídeo presentes nas duas
    const missing = [fromRec, toRec].filter((r) => !r.data.drivers?.length);
    if (missing.length === 0) {
      return { coverage: 'full', note: null, diffs: compareDriverLists(fromRec.data.drivers!, toRec.data.drivers!) };
    }
    const names = missing.map((r) => `"${r.label}"`).join(' e ');
    return {
      coverage: 'gpu-only',
      note: `Só as placas de vídeo presentes nas duas capturas foram comparadas. Os demais drivers não puderam ser comparados porque a lista completa não foi lida em ${names}.`,
      diffs: compareDriverLists(gpuDrivers(fromRec.data), gpuDrivers(toRec.data)).filter((d) => d.kind === 'changed')
    };
  }
}

export function extractKbFromText(text: string): string | null {
  const m = text.match(/\b(KB\d{6,8})\b/i);
  return m?.[1] ? m[1].toUpperCase() : null;
}

export function mapWuaResultCode(code: number): UpdateInstallResult {
  switch (code) {
    case 1:
      return 'in-progress';
    case 2:
    case 3:
      return 'succeeded';
    case 4:
      return 'failed';
    case 5:
      return 'aborted';
    default:
      return 'unknown';
  }
}

export function buildOfficialSupportUrl(rawUrl: string | null, kb: string | null): string | null {
  if (rawUrl) {
    const normalized = rawUrl.replace(/^http:\/\//i, 'https://');
    try {
      const u = new URL(normalized);
      const host = u.hostname.toLowerCase();
      if (
        u.protocol === 'https:' &&
        EXTERNAL_URL_ALLOWLIST.some((allowed) => host === allowed || host.endsWith(`.${allowed}`))
      ) {
        return u.toString();
      }
    } catch {
      // fallback para KB
    }
  }
  if (kb && /^KB\d{6,8}$/i.test(kb)) {
    return `https://support.microsoft.com/help/${kb.slice(2)}`;
  }
  return null;
}

export function normalizeUpdates(rawUpdates: readonly RawUpdateEntry[]): WindowsUpdateEntry[] {
  const byKb = new Map<string, WindowsUpdateEntry>();
  const withoutKb: WindowsUpdateEntry[] = [];

  for (const raw of rawUpdates) {
    const title = (raw.title ?? '').trim();
    if (!title) continue;

    const kb = (raw.kb ? extractKbFromText(raw.kb) : null) ?? extractKbFromText(title);
    const ts = raw.installedAt ? Date.parse(raw.installedAt) : Number.NaN;
    const safeTs = Number.isFinite(ts) ? ts : null;
    const entry: WindowsUpdateEntry = {
      uid: kb
        ? `${kb}:${safeTs ?? 0}`
        : `${raw.source}:${title.toLowerCase().slice(0, 80)}:${safeTs ?? 0}`,
      kb,
      title,
      description: raw.description ? raw.description.slice(0, 300) : null,
      result: mapWuaResultCode(raw.resultCode),
      installedAt: safeTs !== null ? new Date(safeTs).toISOString() : null,
      ts: safeTs,
      source: raw.source,
      supportUrl: buildOfficialSupportUrl(raw.supportUrl, kb)
    };

    if (kb) {
      const existing = byKb.get(kb);
      // Prioriza Windows Update Agent (tem resultado real e hora exata) sobre QFE
      if (!existing) {
        byKb.set(kb, entry);
      } else if (existing.source === 'Win32_QuickFixEngineering' && entry.source === 'Windows Update Agent') {
        byKb.set(kb, entry);
      } else if (existing.source === entry.source && (entry.ts ?? 0) > (existing.ts ?? 0)) {
        byKb.set(kb, entry);
      }
    } else {
      withoutKb.push(entry);
    }
  }

  return [...byKb.values(), ...withoutKb].sort((a, b) => (b.ts ?? 0) - (a.ts ?? 0));
}

export function normalizeDrivers(rawDrivers: readonly RawDriverEntry[]): DriverInventoryEntry[] {
  const seen = new Set<string>();
  const out: DriverInventoryEntry[] = [];

  for (const raw of rawDrivers) {
    const name = (raw.deviceName ?? '').trim();
    if (!name) continue;
    const id = (raw.pnpDeviceId || `${name}|${raw.infName ?? ''}`).toLowerCase();
    if (seen.has(id)) continue;
    seen.add(id);

    out.push({
      id,
      deviceName: name,
      deviceClass: raw.deviceClass ?? null,
      manufacturer: raw.manufacturer ?? null,
      driverProvider: raw.driverProvider ?? null,
      driverVersion: raw.driverVersion ?? null,
      driverDate: raw.driverDate ?? null,
      infName: raw.infName ?? null,
      isSigned: raw.isSigned ?? null,
      pnpDeviceId: raw.pnpDeviceId ?? null
    });
  }

  return out;
}

/**
 * Cruza a data de instalação de atualizações com eventos de falha da Central de Confiabilidade.
 * Sempre rotula a relação como `temporal-proximity` — nunca como causa confirmada.
 */
export function findUpdateFailureProximities(
  updates: readonly WindowsUpdateEntry[],
  failures: readonly ReliabilityEvent[],
  windowHours = 72
): UpdateFailureProximity[] {
  const windowMs = windowHours * 3600_000;
  const out: UpdateFailureProximity[] = [];
  const seen = new Set<string>();

  for (const upd of updates) {
    if (upd.ts === null || !upd.installedAt) continue;
    for (const fail of failures) {
      if (!fail.ts) continue;
      // Considera falhas que ocorreram entre 0 e `windowHours` após a instalação da atualização
      const deltaMs = fail.ts - upd.ts;
      if (deltaMs < 0 || deltaMs > windowMs) continue;

      const key = `${upd.uid}|${fail.uid}`;
      if (seen.has(key)) continue;
      seen.add(key);

      const deltaHours = Math.round((deltaMs / 3600_000) * 10) / 10;
      out.push({
        id: key,
        kind: 'temporal-proximity',
        updateUid: upd.uid,
        updateTitle: upd.title,
        updateKb: upd.kb,
        updateTime: upd.installedAt,
        failureUid: fail.uid,
        failureSummary: fail.summary,
        failureTime: fail.timeCreated,
        deltaHours,
        note: `Falha observada ${deltaHours}h após a instalação desta atualização. Relação de proximidade temporal — não comprova causalidade.`
      });
    }
  }

  return out.sort((a, b) => a.deltaHours - b.deltaHours).slice(0, 30);
}

export function compareDriverLists(
  fromDrivers: readonly DriverInventoryEntry[],
  toDrivers: readonly DriverInventoryEntry[]
): DriverVersionDiff[] {
  const prevMap = new Map(fromDrivers.map((d) => [d.id, d]));
  const currMap = new Map(toDrivers.map((d) => [d.id, d]));
  const diffs: DriverVersionDiff[] = [];

  for (const [id, curr] of currMap) {
    const prev = prevMap.get(id);
    if (!prev) {
      diffs.push({
        id: `add:${id}`,
        deviceName: curr.deviceName,
        deviceClass: curr.deviceClass,
        kind: 'added',
        previousVersion: null,
        currentVersion: curr.driverVersion,
        previousDate: null,
        currentDate: curr.driverDate
      });
      continue;
    }
    if ((prev.driverVersion ?? '') !== (curr.driverVersion ?? '')) {
      diffs.push({
        id: `chg:${id}`,
        deviceName: curr.deviceName,
        deviceClass: curr.deviceClass,
        kind: 'changed',
        previousVersion: prev.driverVersion,
        currentVersion: curr.driverVersion,
        previousDate: prev.driverDate,
        currentDate: curr.driverDate
      });
    }
  }

  for (const [id, prev] of prevMap) {
    if (!currMap.has(id)) {
      diffs.push({
        id: `rem:${id}`,
        deviceName: prev.deviceName,
        deviceClass: prev.deviceClass,
        kind: 'removed',
        previousVersion: prev.driverVersion,
        currentVersion: null,
        previousDate: prev.driverDate,
        currentDate: null
      });
    }
  }

  return diffs;
}

function gpuDrivers(data: Pick<InventorySnapshotData, 'gpus'>): DriverInventoryEntry[] {
  return (data.gpus ?? []).map((g) => ({
    id: (g.pnpDeviceId || g.name).toLowerCase(),
    deviceName: g.name,
    deviceClass: 'Display',
    manufacturer: g.vendor,
    driverProvider: g.vendor,
    driverVersion: g.driverVersion,
    driverDate: g.driverDate,
    infName: null,
    isSigned: null,
    pnpDeviceId: g.pnpDeviceId
  }));
}
