import crypto from 'node:crypto';
import type {
  DriversCenterScanReport,
  PnpDeviceRaw,
  ResolvedDriverDevice
} from '@shared/types/drivers-center';

export const DRIVER_LOG_SCHEMA_VERSION = 1;
const MAX_LOG_LINES = 2000;
const MAX_LOG_BYTES = 2 * 1024 * 1024;

/**
 * Remove nome de usuário, caminhos pessoais, credenciais e tokens sensíveis do texto do log,
 * preservando integralmente Hardware IDs (PCI/USB/ACPI/HDAUDIO) necessários à análise.
 */
export function sanitizeDriverLogText(raw: string | null | undefined): string {
  if (!raw) return '';
  return raw
    .replace(/[A-Za-z]:\\Users\\[^\\\r\n"'<>]+/gi, 'C:\\Users\\[USUARIO]')
    .replace(/(password|passwd|token|secret|apikey|api_key|authorization)\s*[:=]\s*[^\s,;]+/gi, '$1=[REDACTED]')
    .replace(/DESKTOP-[A-Z0-9-]+|LAPTOP-[A-Z0-9-]+/gi, '[PC-NAME]')
    .trim();
}

/**
 * Gera identificador local pseudonimizado estável por sessão para correlacionar registros
 * sem expor seriais ou identificadores únicos de instância PnP.
 */
export function pseudonymizeInstanceId(instanceId: string, sessionSalt: string): string {
  const hash = crypto
    .createHash('sha256')
    .update(`${sessionSalt}:${instanceId.toUpperCase()}`)
    .digest('hex')
    .slice(0, 12);
  return `dev-${hash}`;
}

export interface DriverScanLogBuildInput {
  appVersion: string;
  sessionId: string;
  report: DriversCenterScanReport;
  rawDevices: readonly PnpDeviceRaw[];
  totalDurationMs: number;
  scanCompleteness: 'complete' | 'partial' | 'canceled';
}

/**
 * Constrói arquivo `.log` em formato JSON Lines (UTF-8), sanitizado e com limites
 * de linhas/tamanho, conforme o contrato de diagnóstico do CoreShift.
 */
export function buildDriversScanLogJsonl(input: DriverScanLogBuildInput): string {
  const { appVersion, sessionId, report, rawDevices, totalDurationMs, scanCompleteness } = input;
  const lines: string[] = [];

  const pushRecord = (obj: Record<string, unknown>) => {
    if (lines.length >= MAX_LOG_LINES) return;
    const serialized = JSON.stringify(obj);
    lines.push(serialized);
  };

  // 1. Início da sessão
  pushRecord({
    type: 'session_start',
    logSchemaVersion: DRIVER_LOG_SCHEMA_VERSION,
    appVersion,
    sessionId,
    timestamp: new Date(report.scannedAt).toISOString(),
    onlineDiscoveryExecuted: report.onlineDiscoveryExecuted,
    platform: {
      platformType: report.platform.platformType,
      computerManufacturer: sanitizeDriverLogText(report.platform.computerManufacturer),
      computerModel: sanitizeDriverLogText(report.platform.computerModel),
      boardManufacturer: sanitizeDriverLogText(report.platform.boardManufacturer),
      boardProduct: sanitizeDriverLogText(report.platform.boardProduct),
      boardRevision: report.platform.boardRevision,
      boardRevisionSource: report.platform.boardRevisionSource ?? 'unknown',
      windowsCaption: report.platform.windowsCaption,
      windowsVersion: report.platform.windowsVersion,
      windowsBuild: report.platform.windowsBuild,
      windowsArch: report.platform.windowsArch
    }
  });

  const resolvedByInstance = new Map<string, ResolvedDriverDevice>();
  for (const d of [...report.motherboard, ...report.peripherals]) {
    resolvedByInstance.set(d.instanceId.toUpperCase(), d);
  }

  // 2. Inventário por dispositivo (todos os dispositivos coletados)
  for (const raw of rawDevices) {
    const pseudoId = pseudonymizeInstanceId(raw.instanceId, sessionId);
    const resolved = resolvedByInstance.get(raw.instanceId.toUpperCase());
    pushRecord({
      type: 'device_inventory',
      sessionId,
      devicePseudoId: pseudoId,
      deviceClass: raw.deviceClass,
      name: sanitizeDriverLogText(raw.name),
      busType: raw.busType,
      hardwareIds: raw.hardwareIds,
      compatibleIds: raw.compatibleIds,
      manufacturer: sanitizeDriverLogText(raw.manufacturer),
      driverProvider: sanitizeDriverLogText(raw.driverProvider),
      driverVersion: raw.driverVersion,
      driverDate: raw.driverDate,
      driverInfName: raw.driverInfName,
      problemCode: raw.problemCode,
      isInboxDriver: Boolean(raw.isInboxDriver),
      inMotherboardScope: Boolean(resolved && resolved.tab === 'motherboard'),
      category: resolved?.category ?? 'outside-scope'
    });
  }

  // 3, 4, 5. Consultas por fonte, avaliação de candidatos e decisão por dispositivo (Placa-mãe)
  const totalsByStatus: Record<string, number> = {};
  const errorsByProvider: Record<string, number> = {};

  for (const dev of report.motherboard) {
    const pseudoId = pseudonymizeInstanceId(dev.instanceId, sessionId);
    totalsByStatus[dev.status] = (totalsByStatus[dev.status] ?? 0) + 1;

    const analysis = dev.analysis;
    if (analysis) {
      for (const src of analysis.consultedSources) {
        if (src.status === 'timeout' || src.status === 'unavailable' || src.status === 'policy-blocked') {
          errorsByProvider[src.source] = (errorsByProvider[src.source] ?? 0) + 1;
        }
        pushRecord({
          type: 'source_query',
          sessionId,
          devicePseudoId: pseudoId,
          source: src.source,
          label: sanitizeDriverLogText(src.label),
          scopeOrId: src.scopeOrId ?? dev.hardwareIdSummary,
          consultedAt: new Date(src.consultedAt).toISOString(),
          durationMs: src.durationMs ?? 0,
          status: src.status,
          candidateCount: src.candidateCount,
          code: src.code ?? null,
          fromCache: Boolean(src.fromCache),
          detail: sanitizeDriverLogText(src.detail)
        });
      }

      for (const rej of analysis.rejectedCandidates) {
        pushRecord({
          type: 'candidate_evaluation',
          sessionId,
          devicePseudoId: pseudoId,
          source: rej.source,
          title: sanitizeDriverLogText(rej.title),
          proposedVersion: rej.proposedVersion,
          matchedId: analysis.matchedHardwareId,
          decision: 'rejected',
          code: rej.code ?? 'HARDWARE_ID_MISMATCH',
          evidence: sanitizeDriverLogText(rej.reason)
        });
      }
    }

    for (const offer of dev.offers) {
      pushRecord({
        type: 'candidate_evaluation',
        sessionId,
        devicePseudoId: pseudoId,
        source: offer.discoverySource ?? 'oem-catalog',
        title: sanitizeDriverLogText(offer.title),
        proposedVersion: offer.proposedVersion,
        matchedId: offer.matchedHardwareId ?? dev.hardwareIdSummary,
        decision: offer.selectable ? 'accepted' : 'pending',
        code: offer.selectable
          ? 'COMPATIBLE_MATCH'
          : offer.delivery === 'manual-link'
            ? 'MANUAL_PORTAL_ONLY'
            : 'PENDING_INF_VALIDATION',
        evidence: sanitizeDriverLogText(offer.compatibilityReason)
      });
    }

    const bestEligible = dev.offers.find((o) => o.selectable) ?? null;
    pushRecord({
      type: 'device_decision',
      sessionId,
      devicePseudoId: pseudoId,
      deviceName: sanitizeDriverLogText(dev.displayName),
      category: dev.category,
      finalStatus: dev.status,
      reason: sanitizeDriverLogText(analysis?.decisionReason ?? dev.statusSummary),
      missingEvidence: sanitizeDriverLogText(analysis?.missingEvidence),
      versionScopeNote: sanitizeDriverLogText(analysis?.versionScopeNote),
      consultedSources: (analysis?.consultedSources ?? []).map((s) => `${s.source}:${s.status}`),
      bestEligibleOffer: bestEligible
        ? { offerId: bestEligible.offerId, title: bestEligible.title, version: bestEligible.proposedVersion }
        : null,
      availableAction: sanitizeDriverLogText(analysis?.recommendedAction),
      codes: analysis?.diagnosticCodes ?? []
    });
  }

  // 6. Fechamento da sessão
  pushRecord({
    type: 'session_end',
    sessionId,
    timestamp: new Date().toISOString(),
    totalDurationMs,
    scanCompleteness,
    totalDevicesInventoried: rawDevices.length,
    totalMotherboardComponents: report.motherboard.length,
    totalPeripherals: report.peripherals.length,
    totalsByStatus,
    errorsByProvider
  });

  let output = lines.join('\n') + '\n';
  if (Buffer.byteLength(output, 'utf8') > MAX_LOG_BYTES) {
    output = output.slice(0, MAX_LOG_BYTES) + '\n{"type":"truncated","reason":"MAX_LOG_BYTES_EXCEEDED"}\n';
  }
  return output;
}
