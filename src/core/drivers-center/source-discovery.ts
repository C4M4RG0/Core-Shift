import https from 'node:https';
import { runScriptJson } from '@core/security/powershell';
import type {
  ComputerPlatformIdentity,
  DriverDiagnosticCode,
  DriverDiscoverySourceId,
  PnpDeviceRaw,
  SourceQueryResult,
  SourceQueryStatus
} from '@shared/types/drivers-center';
import {
  findMotherboardProfile,
  isUnknownBoardRevision,
  resolveMotherboardPortalForProfile
} from './board-profiles';

export interface ExternalDriverCandidate {
  candidateId: string;
  source: DriverDiscoverySourceId;
  sourceLabel: string;
  title: string;
  version: string | null;
  releaseDate: string | null;
  /** Hardware IDs declarados no pacote/INF ou no WUA. Se vazio, é um candidato baseado apenas em nome. */
  declaredHardwareIds: string[];
  /** Subsistema obrigatório declarado no INF (ex.: 078C1028), quando aplicável. */
  requiredSubsys?: string | null;
  /** Arquiteturas suportadas pelo INF. */
  supportedArch?: Array<'x64' | 'arm64'>;
  /** Build mínimo do Windows exigido pelo INF. */
  minWindowsBuild?: number;
  /** Revisão de placa-mãe exigida, se houver. */
  requiredBoardRevision?: string | null;
  /** Ramo do driver (ex.: 'oem-dell', 'generic-realtek', 'windows-inbox'). */
  driverBranch?: string | null;
  /** True quando o pacote foi publicado como específico OEM para o modelo exato. */
  isOemSpecific?: boolean;
  /** True quando os metadados do INF foram validados (vs. resultado bruto de busca HTML). */
  infMetadataValidated: boolean;
  sourceUrl: string;
  downloadUrl: string | null;
  expectedPublisher: string | null;
  expectedSha256: string | null;
  signatureTrustMode?: 'vendor' | 'whql' | 'vendor-or-whql';
  requiresReboot: boolean;
}

export interface WuaSearchResponse {
  status: SourceQueryStatus;
  detail: string;
  consultedAt: number;
  candidates: ExternalDriverCandidate[];
  fromCache?: boolean;
}

export interface CatalogSearchResponse {
  status: SourceQueryStatus;
  detail: string;
  consultedAt: number;
  queriedHardwareId: string;
  manualSearchUrl: string;
  candidates: ExternalDriverCandidate[];
  fromCache?: boolean;
}

export interface OemSearchResponse {
  status: SourceQueryStatus;
  detail: string;
  consultedAt: number;
  portalLabel: string;
  portalUrl: string;
  candidates: ExternalDriverCandidate[];
  fromCache?: boolean;
}

export interface DriverDiscoveryProvider {
  queryWindowsUpdateAgent(signal?: AbortSignal, forceRefresh?: boolean): Promise<WuaSearchResponse>;
  queryMicrosoftCatalog(
    hardwareIdsOrdered: readonly string[],
    signal?: AbortSignal,
    forceRefresh?: boolean
  ): Promise<CatalogSearchResponse>;
  queryOemSource(
    platform: ComputerPlatformIdentity,
    device: PnpDeviceRaw,
    signal?: AbortSignal,
    forceRefresh?: boolean
  ): Promise<OemSearchResponse>;
}

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const WUA_CACHE_TTL_MS = 5 * 60 * 1000;
const CATALOG_CACHE_TTL_MS = 10 * 60 * 1000;

export function buildCatalogSearchUrl(hardwareId: string): string {
  return `https://www.catalog.update.microsoft.com/Search.aspx?q=${encodeURIComponent(hardwareId)}`;
}

export function getOemSupportPortal(platform: ComputerPlatformIdentity): { label: string; url: string } {
  const profile = findMotherboardProfile(platform);
  if (profile) {
    const resolved = resolveMotherboardPortalForProfile(profile, platform.boardRevision);
    return { label: resolved.label, url: resolved.url };
  }

  const isOem = platform.platformType === 'oem-laptop' || platform.platformType === 'oem-desktop';
  const mfr = (
    isOem
      ? platform.computerManufacturer ?? ''
      : platform.boardManufacturer ?? platform.computerManufacturer ?? ''
  ).toLowerCase();

  const modelSuffix = isOem
    ? platform.computerModel
      ? ` (${platform.computerModel})`
      : ''
    : platform.boardProduct
      ? ` (${platform.boardProduct}${platform.boardRevision ? ` ${platform.boardRevision}` : ''})`
      : '';

  if (mfr.includes('dell')) return { label: `Suporte Oficial Dell${modelSuffix}`, url: 'https://www.dell.com/support/home/' };
  if (mfr.includes('lenovo')) return { label: `Suporte Oficial Lenovo${modelSuffix}`, url: 'https://pcsupport.lenovo.com/' };
  if (mfr.includes('hp') || mfr.includes('hewlett')) return { label: `Suporte Oficial HP${modelSuffix}`, url: 'https://support.hp.com/' };
  if (mfr.includes('acer')) return { label: `Suporte Oficial Acer${modelSuffix}`, url: 'https://www.acer.com/support' };
  if (mfr.includes('asus')) return { label: `Suporte Oficial ASUS${modelSuffix}`, url: 'https://www.asus.com/support/' };
  if (mfr.includes('gigabyte')) return { label: `Suporte Oficial GIGABYTE${modelSuffix}`, url: 'https://www.gigabyte.com/Support' };
  if (mfr.includes('msi') || mfr.includes('micro-star')) return { label: `Suporte Oficial MSI${modelSuffix}`, url: 'https://www.msi.com/support' };
  if (mfr.includes('asrock')) return { label: `Suporte Oficial ASRock${modelSuffix}`, url: 'https://www.asrock.com/support/' };
  return { label: 'Microsoft Update Catalog', url: 'https://www.catalog.update.microsoft.com/' };
}

function fetchHttpsText(url: string, timeoutMs: number, signal?: AbortSignal): Promise<string> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error('ABORTED'));
      return;
    }

    const u = new URL(url);
    if (u.protocol !== 'https:' || u.hostname.toLowerCase() !== 'www.catalog.update.microsoft.com') {
      reject(new Error('CATALOG_HOST_BLOCKED'));
      return;
    }

    const req = https.get(
      url,
      {
        timeout: timeoutMs,
        headers: {
          'User-Agent': 'CoreShift-DriverDiagnostic/1.5',
          Accept: 'text/html,application/xhtml+xml'
        }
      },
      (res) => {
        if ((res.statusCode ?? 0) !== 200) {
          res.resume();
          reject(new Error(`HTTP_${res.statusCode ?? 0}`));
          return;
        }
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (chunk: string) => {
          body += chunk;
          if (body.length > 1024 * 1024) {
            req.destroy(new Error('RESPONSE_TOO_LARGE'));
          }
        });
        res.on('end', () => resolve(body));
      }
    );

    const onAbort = () => {
      req.destroy(new Error('ABORTED'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });

    req.on('timeout', () => req.destroy(new Error('TIMEOUT')));
    req.on('error', (err) => {
      signal?.removeEventListener('abort', onAbort);
      reject(err);
    });
    req.on('close', () => {
      signal?.removeEventListener('abort', onAbort);
    });
  });
}

/**
 * Interpreta resultados HTML do Microsoft Update Catalog como candidatos brutos
 * (sempre com `infMetadataValidated: false` até que o INF real seja inspecionado).
 */
export function parseMicrosoftCatalogHtml(html: string, queriedHwId: string, searchUrl: string): ExternalDriverCandidate[] {
  if (/id="ctl00_catalogBody_noResultText"|no results found|nenhum resultado/i.test(html)) {
    return [];
  }

  const candidates: ExternalDriverCandidate[] = [];
  const rowRx = /<tr[^>]*id="([^"]+_R\d+)"[^>]*>([\s\S]*?)<\/tr>/gi;
  let match: RegExpExecArray | null;
  while ((match = rowRx.exec(html)) !== null && candidates.length < 8) {
    const rowId = match[1] ?? `cat-${candidates.length}`;
    const rowHtml = match[2] ?? '';
    const titleMatch = rowHtml.match(/<a[^>]*id="[^"]*_link"[^>]*>([\s\S]*?)<\/a>/i);
    const title = titleMatch?.[1]?.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
    if (!title) continue;

    const verMatch = title.match(/\b(\d+\.\d+\.\d+(?:\.\d+)?)\b/);
    candidates.push({
      candidateId: `muc-${rowId}`,
      source: 'microsoft-update-catalog',
      sourceLabel: 'Microsoft Update Catalog',
      title,
      version: verMatch?.[1] ?? null,
      releaseDate: null,
      declaredHardwareIds: [queriedHwId],
      infMetadataValidated: false,
      sourceUrl: searchUrl,
      downloadUrl: null,
      expectedPublisher: null,
      expectedSha256: null,
      requiresReboot: false
    });
  }

  return candidates;
}

export class DefaultDriverDiscoveryProvider implements DriverDiscoveryProvider {
  private wuaCache: CacheEntry<WuaSearchResponse> | null = null;
  private catalogCache = new Map<string, CacheEntry<CatalogSearchResponse>>();

  async queryWindowsUpdateAgent(signal?: AbortSignal, forceRefresh = false): Promise<WuaSearchResponse> {
    if (signal?.aborted) {
      return {
        status: 'canceled',
        detail: 'Consulta ao Windows Update Agent cancelada pelo usuário.',
        consultedAt: Date.now(),
        candidates: []
      };
    }

    const now = Date.now();
    if (!forceRefresh && this.wuaCache && this.wuaCache.expiresAt > now) {
      return { ...this.wuaCache.value, fromCache: true };
    }

    try {
      const raw = await runScriptJson<{
        status: SourceQueryStatus;
        detail: string;
        offers: Array<{
          updateId: string | null;
          title: string | null;
          driverHardwareId: string | null;
          driverModel: string | null;
          driverManufacturer: string | null;
          driverClass: string | null;
          driverVerDate: string | null;
          rebootRequired: boolean;
        }>;
      }>('wua-driver-search', {}, 40000);

      const candidates: ExternalDriverCandidate[] = (raw.offers ?? [])
        .filter((o) => Boolean(o.title))
        .map((o, idx) => {
          const verMatch = o.title?.match(/\b(\d+\.\d+\.\d+(?:\.\d+)?)\b/);
          return {
            candidateId: `wua-${o.updateId ?? idx}`,
            source: 'windows-update-agent',
            sourceLabel: 'Windows Update Agent',
            title: o.title!,
            version: verMatch?.[1] ?? null,
            releaseDate: o.driverVerDate,
            declaredHardwareIds: o.driverHardwareId ? [o.driverHardwareId] : [],
            infMetadataValidated: Boolean(o.driverHardwareId),
            sourceUrl: 'ms-settings:windowsupdate',
            downloadUrl: null,
            expectedPublisher: o.driverManufacturer ?? 'Microsoft Windows Update',
            expectedSha256: null,
            requiresReboot: Boolean(o.rebootRequired)
          };
        });

      const res: WuaSearchResponse = {
        status: raw.status,
        detail: raw.detail,
        consultedAt: Date.now(),
        candidates
      };

      if (res.status === 'ok' || res.status === 'no-results' || res.status === 'policy-blocked') {
        this.wuaCache = { value: res, expiresAt: Date.now() + WUA_CACHE_TTL_MS };
      }
      return res;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const isTimeout = /TIMEOUT|tempo limite/i.test(msg);
      return {
        status: isTimeout ? 'timeout' : 'unavailable',
        detail: isTimeout
          ? 'Tempo limite excedido ao consultar o Windows Update Agent.'
          : `Windows Update Agent indisponível: ${msg}`,
        consultedAt: Date.now(),
        candidates: []
      };
    }
  }

  async queryMicrosoftCatalog(
    hardwareIdsOrdered: readonly string[],
    signal?: AbortSignal,
    forceRefresh = false
  ): Promise<CatalogSearchResponse> {
    const primaryHwId = hardwareIdsOrdered[0] ?? '';
    const manualSearchUrl = buildCatalogSearchUrl(primaryHwId);

    if (!primaryHwId) {
      return {
        status: 'inconclusive',
        detail: 'Hardware ID ausente para consulta ao Microsoft Update Catalog.',
        consultedAt: Date.now(),
        queriedHardwareId: '',
        manualSearchUrl: 'https://www.catalog.update.microsoft.com/',
        candidates: []
      };
    }

    if (signal?.aborted) {
      return {
        status: 'canceled',
        detail: 'Consulta ao Microsoft Update Catalog cancelada.',
        consultedAt: Date.now(),
        queriedHardwareId: primaryHwId,
        manualSearchUrl,
        candidates: []
      };
    }

    const cacheKey = primaryHwId.toUpperCase();
    const now = Date.now();
    const cached = this.catalogCache.get(cacheKey);
    if (!forceRefresh && cached && cached.expiresAt > now) {
      return { ...cached.value, fromCache: true };
    }

    // Tenta até 3 Hardware IDs em ordem de especificidade (ex.: SUBSYS&REV -> SUBSYS -> VEN&DEV sem CC_xxxx)
    const idsToTry = hardwareIdsOrdered
      .filter((id) => !/&CC_[0-9A-F]{4}/i.test(id))
      .slice(0, 3);
    for (const hwId of idsToTry) {
      const searchUrl = buildCatalogSearchUrl(hwId);
      try {
        const html = await fetchHttpsText(searchUrl, 12000, signal);
        const candidates = parseMicrosoftCatalogHtml(html, hwId, searchUrl);
        if (candidates.length > 0) {
          const res: CatalogSearchResponse = {
            status: 'inconclusive',
            detail: `${candidates.length} candidato(s) listado(s) no Microsoft Update Catalog para ${hwId}. A resposta web não expõe a seção completa do INF para validação automática; utilize a pesquisa oficial.`,
            consultedAt: Date.now(),
            queriedHardwareId: hwId,
            manualSearchUrl: searchUrl,
            candidates
          };
          this.catalogCache.set(cacheKey, { value: res, expiresAt: Date.now() + CATALOG_CACHE_TTL_MS });
          return res;
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (msg === 'ABORTED') {
          return {
            status: 'canceled',
            detail: 'Consulta ao Microsoft Update Catalog cancelada.',
            consultedAt: Date.now(),
            queriedHardwareId: hwId,
            manualSearchUrl: searchUrl,
            candidates: []
          };
        }
        const isTimeout = msg === 'TIMEOUT';
        return {
          status: isTimeout ? 'timeout' : 'unavailable',
          detail: isTimeout
            ? `Tempo limite excedido ao consultar o Microsoft Update Catalog para ${hwId}.`
            : `Microsoft Update Catalog indisponível (${msg}). Use a pesquisa manual oficial.`,
          consultedAt: Date.now(),
          queriedHardwareId: hwId,
          manualSearchUrl: searchUrl,
          candidates: []
        };
      }
    }

    const emptyRes: CatalogSearchResponse = {
      status: 'no-results',
      detail: `Nenhum pacote encontrado no Microsoft Update Catalog para ${idsToTry.join(' / ')}.`,
      consultedAt: Date.now(),
      queriedHardwareId: primaryHwId,
      manualSearchUrl,
      candidates: []
    };
    this.catalogCache.set(cacheKey, { value: emptyRes, expiresAt: Date.now() + CATALOG_CACHE_TTL_MS });
    return emptyRes;
  }

  async queryOemSource(platform: ComputerPlatformIdentity): Promise<OemSearchResponse> {
    const portal = getOemSupportPortal(platform);
    const profile = findMotherboardProfile(platform);
    const isOem = platform.platformType === 'oem-laptop' || platform.platformType === 'oem-desktop';
    const revUnknown = isUnknownBoardRevision(platform.boardRevision);

    if (profile && revUnknown) {
      return {
        status: 'inconclusive',
        detail: `Revisão da placa-mãe ${platform.boardProduct ?? ''} não informada no SMBIOS ("${platform.boardRevision ?? 'vazio'}"). Confirme a revisão física (${profile.revisions.map((r) => r.revision).join(', ')}) para selecionar a página oficial exata.`,
        consultedAt: Date.now(),
        portalLabel: portal.label,
        portalUrl: portal.url,
        candidates: []
      };
    }

    return {
      status: 'no-results',
      detail: isOem
        ? `Portal OEM identificado (${portal.label}). Sem feed automatizado autenticado do fabricante para este modelo; disponível para consulta manual.`
        : `Suporte da placa-mãe identificado (${portal.label}). Disponível para consulta manual.`,
      consultedAt: Date.now(),
      portalLabel: portal.label,
      portalUrl: portal.url,
      candidates: []
    };
  }
}

export function toSourceSummary(
  source: DriverDiscoverySourceId,
  label: string,
  status: SourceQueryStatus,
  consultedAt: number,
  candidateCount: number,
  detail: string,
  fromCache?: boolean,
  extra?: { durationMs?: number; scopeOrId?: string; code?: DriverDiagnosticCode }
): SourceQueryResult {
  return {
    source,
    label,
    status,
    consultedAt,
    candidateCount,
    detail,
    fromCache,
    durationMs: extra?.durationMs,
    scopeOrId: extra?.scopeOrId,
    code: extra?.code
  };
}
