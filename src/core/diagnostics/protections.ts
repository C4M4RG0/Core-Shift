import { runScriptJson } from '@core/security/powershell';
import type { AppLogger } from '@core/storage/logger';
import { ALLOWED_WINDOWS_SETTINGS_URIS } from '@shared/constants/app';
import type {
  ProtectionDetail,
  ProtectionId,
  ProtectionItem,
  ProtectionsReport,
  ProtectionState
} from '@shared/types/protections';

export interface RawProtectionItem {
  id: ProtectionId;
  name: string;
  state: ProtectionState;
  summary: string;
  details: ProtectionDetail[];
  source: string;
  windowsSettingsUri: string | null;
}

export interface RawProtectionsPayload {
  items: RawProtectionItem[];
}

export type ProtectionsFetcher = () => Promise<RawProtectionsPayload>;

const defaultFetcher: ProtectionsFetcher = () =>
  runScriptJson<RawProtectionsPayload>('protections-check', {}, 25000);

const VALID_STATES: ReadonlySet<ProtectionState> = new Set([
  'enabled',
  'disabled',
  'absent',
  'access-denied',
  'unavailable'
]);

const BITLOCKER_RECOVERY_KEY_RX = /\b\d{6}(?:-\d{6}){3,}\b/;
const SENSITIVE_LABEL_RX = /recovery|chave|password|senha|secret|credential|token|protector/i;

export class ProtectionsService {
  constructor(
    private readonly fetcher: ProtectionsFetcher = defaultFetcher,
    private readonly logger?: AppLogger
  ) {}

  async check(): Promise<ProtectionsReport> {
    const checkedAt = Date.now();
    let raw: RawProtectionsPayload;
    try {
      raw = await this.fetcher();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.logger?.warn('protections', 'Falha ao verificar proteções do PC', { error: msg });
      return {
        checkedAt,
        items: [
          {
            id: 'windows-defender',
            name: 'Verificação das proteções do PC',
            state: 'unavailable',
            summary: `Não foi possível consultar as proteções do sistema: ${msg}`,
            details: [],
            source: 'CoreShift',
            checkedAt,
            windowsSettingsUri: 'ms-settings:windowsdefender'
          }
        ]
      };
    }

    const items: ProtectionItem[] = (raw.items ?? []).map((item) => sanitizeProtectionItem(item, checkedAt));
    return { checkedAt, items };
  }
}

export function sanitizeProtectionItem(raw: RawProtectionItem, checkedAt: number): ProtectionItem {
  // Nunca converte estado desconhecido/sem permissão em 'disabled'
  const state: ProtectionState = VALID_STATES.has(raw.state) ? raw.state : 'unavailable';

  const safeDetails: ProtectionDetail[] = (raw.details ?? [])
    .filter((d) => !SENSITIVE_LABEL_RX.test(d.label) && !BITLOCKER_RECOVERY_KEY_RX.test(d.value))
    .map((d) => ({
      label: String(d.label).slice(0, 80),
      value: String(d.value).slice(0, 160)
    }));

  const safeUri =
    raw.windowsSettingsUri &&
    (ALLOWED_WINDOWS_SETTINGS_URIS as readonly string[]).includes(raw.windowsSettingsUri)
      ? raw.windowsSettingsUri
      : null;

  const safeSummary = BITLOCKER_RECOVERY_KEY_RX.test(raw.summary)
    ? '[Conteúdo sensível omitido]'
    : String(raw.summary).slice(0, 300);

  return {
    id: raw.id,
    name: raw.name,
    state,
    summary: safeSummary,
    details: safeDetails,
    source: raw.source,
    checkedAt,
    windowsSettingsUri: safeUri
  };
}
