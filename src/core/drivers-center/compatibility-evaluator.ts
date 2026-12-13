import type {
  ComputerPlatformIdentity,
  DriverCompatibilityAnalysis,
  DriverDeviceStatus,
  DriverDiagnosticCode,
  DriverOffer,
  HardwareMatchKind,
  IgnoredDriverVersionRecord,
  MotherboardComponentCategory,
  PnpDeviceRaw,
  RejectedCandidateSummary,
  ResolvedDriverDevice,
  SourceQueryResult
} from '@shared/types/drivers-center';
import { findMotherboardProfile, isUnknownBoardRevision } from './board-profiles';
import { compareVersions } from './peripherals-catalog';
import {
  MOTHERBOARD_COMPONENT_CATALOG,
  type MotherboardComponentPackage
} from './motherboard-catalog';
import {
  buildCatalogSearchUrl,
  getOemSupportPortal,
  toSourceSummary,
  type CatalogSearchResponse,
  type ExternalDriverCandidate,
  type OemSearchResponse,
  type WuaSearchResponse
} from './source-discovery';

const INBOX_WINDOWS_INFS = new Set([
  'usbxhci.inf',
  'usbhub3.inf',
  'usbstor.inf',
  'hdaudbus.inf',
  'hdaudio.inf',
  'spaceport.inf',
  'storahci.inf',
  'stornvme.inf',
  'input.inf',
  'bth.inf',
  'netrtwlane.inf'
]);

/**
 * Normaliza Hardware ID preservando SUBSYS, REV e MI em maiúsculas.
 */
export function normalizeHardwareId(raw: string): string {
  return raw.trim().toUpperCase().replace(/\s+/g, '');
}

/**
 * Extrai a lista ordenada de Hardware IDs (do mais específico para o mais genérico),
 * preservando SUBSYS, REV e MI.
 */
export function buildOrderedHardwareIds(dev: PnpDeviceRaw): string[] {
  const ordered: string[] = [];
  const pushUnique = (id: string | null | undefined) => {
    if (!id) return;
    const norm = normalizeHardwareId(id);
    if (norm && !ordered.includes(norm)) ordered.push(norm);
  };

  for (const h of dev.hardwareIds) pushUnique(h);

  // Sintetiza IDs ordenados caso hardwareIds venha vazio
  if (dev.ven && dev.dev) {
    if (dev.subsys && dev.rev) pushUnique(`PCI\\VEN_${dev.ven}&DEV_${dev.dev}&SUBSYS_${dev.subsys}&REV_${dev.rev}`);
    if (dev.subsys) pushUnique(`PCI\\VEN_${dev.ven}&DEV_${dev.dev}&SUBSYS_${dev.subsys}`);
    pushUnique(`PCI\\VEN_${dev.ven}&DEV_${dev.dev}`);
  } else if (dev.vid && dev.pid) {
    if (dev.usbInterface) pushUnique(`USB\\VID_${dev.vid}&PID_${dev.pid}&MI_${dev.usbInterface}`);
    pushUnique(`USB\\VID_${dev.vid}&PID_${dev.pid}`);
  }

  return ordered;
}

export function isWindowsNativeDriver(dev: PnpDeviceRaw): boolean {
  if (dev.isInboxDriver === true) return true;
  const inf = (dev.driverInfName ?? '').toLowerCase();
  const provider = (dev.driverProvider ?? '').toLowerCase();
  if (!inf) return false;
  if (/^oem\d+\.inf$/i.test(inf)) return false;
  return provider.startsWith('microsoft') || INBOX_WINDOWS_INFS.has(inf);
}

export function extractSubsysFromId(hwId: string): string | null {
  const m = hwId.toUpperCase().match(/SUBSYS_([0-9A-F]{8})/);
  return m?.[1] ?? null;
}

export function isGpuDisplayAudioDevice(dev: PnpDeviceRaw): boolean {
  const allIds = [dev.instanceId, ...dev.hardwareIds].join(' ').toUpperCase();
  // HDAUDIO de placa de vídeo: AMD (VEN_1002&DEV_AA01), NVIDIA (VEN_10DE), Intel Display Audio (VEN_8086&DEV_28..)
  if (/HDAUDIO\\FUNC_01&VEN_1002&DEV_AA\d\d/i.test(allIds)) return true;
  if (/HDAUDIO\\FUNC_01&VEN_10DE/i.test(allIds)) return true;
  if (/HDAUDIO\\FUNC_01&VEN_8086&DEV_28[0-9A-F]{2}/i.test(allIds)) return true;
  return false;
}

export function classifyComponentCategory(dev: PnpDeviceRaw): MotherboardComponentCategory | null {
  const name = dev.name.toLowerCase();
  const cls = (dev.deviceClass ?? '').toLowerCase();
  const inst = dev.instanceId.toUpperCase();

  // Áudio HDMI / DisplayPort de GPU (encaminhado para Drivers de vídeo!)
  if (isGpuDisplayAudioDevice(dev)) {
    return 'gpu-audio';
  }

  // Controladores de armazenamento / boot (incluindo ROOT\Spaceport — Microsoft Storage Spaces)
  if (
    inst.startsWith('ROOT\\SPACEPORT') ||
    cls === 'scsiadapter' ||
    cls === 'hdc' ||
    /spaceport|espa[çc]os de armazenamento|storage spaces|nvme|sata|ahci|raid|\bvmd\b|storage controller|controlador de armazenamento/i.test(
      name
    )
  ) {
    return 'storage';
  }

  if (cls === 'net') {
    if (/wi-?fi|wireless|wlan|802\.11|ax2\d\d|mt79\d\d|8852|qca9/i.test(name)) return 'wifi';
    if (/bluetooth|wan miniport|virtual|vpn|hyper-v|loopback|tap-|radmin/i.test(name)) return null;
    if (/ethernet|gbe|\bfe\b|gigabit|lan|family controller|i219|i225|i226|8168|8125|8136/i.test(name)) {
      return 'ethernet';
    }
    return null;
  }

  if (cls === 'bluetooth' && (dev.busType === 'USB' || dev.busType === 'PCI')) {
    if (/intel|realtek|mediatek|qualcomm|qca|generic bluetooth|wireless bluetooth/i.test(name)) {
      return 'bluetooth';
    }
    return null;
  }

  if (cls === 'media' && /realtek|high definition audio|smart sound|amd audio|intel.*audio/i.test(name)) {
    return 'audio';
  }

  if (cls === 'usb' && /xhci|extensible host|host controller|controlador host/i.test(name)) {
    return 'usb';
  }

  if (
    cls === 'system' &&
    /smbus|chipset|lpc|amd.*gpio|amd.*psp|amd.*pci|intel.*management engine|intel.*serial io/i.test(name)
  ) {
    return 'chipset';
  }

  // Dispositivos desconhecidos ou com problema no Gerenciador de Dispositivos
  if (cls === 'unknown' || (dev.problemCode !== 0 && (dev.busType === 'PCI' || dev.busType === 'ACPI'))) {
    return 'unknown';
  }

  return null;
}

interface CandidateMatchEvaluation {
  compatible: boolean;
  matchKind: HardwareMatchKind;
  matchedHardwareId: string | null;
  rejectionReason: string | null;
}

/**
 * Avalia correspondência de um candidato contra os Hardware IDs e Compatible IDs do dispositivo,
 * validando SUBSYS exigido, arquitetura, build, revisão da placa e ramo OEM.
 */
export function evaluateCandidateAgainstDevice(
  candidate: ExternalDriverCandidate,
  dev: PnpDeviceRaw,
  platform: ComputerPlatformIdentity,
  deviceHwIds: readonly string[],
  deviceCompatIds: readonly string[]
): CandidateMatchEvaluation {
  // 1. Rejeita correspondência baseada apenas no nome (sem Hardware ID declarado)
  if (!candidate.declaredHardwareIds || candidate.declaredHardwareIds.length === 0) {
    return {
      compatible: false,
      matchKind: 'name-only-rejected',
      matchedHardwareId: null,
      rejectionReason:
        'Candidato baseado apenas no nome do dispositivo, sem Hardware ID verificável. Bloqueado por segurança.'
    };
  }

  const normDeclared = candidate.declaredHardwareIds.map(normalizeHardwareId);

  // 2. Valida SUBSYS obrigatório no INF, se especificado
  if (candidate.requiredSubsys) {
    const devSubsys = dev.subsys?.toUpperCase() ?? null;
    if (!devSubsys || devSubsys !== candidate.requiredSubsys.toUpperCase()) {
      return {
        compatible: false,
        matchKind: 'none',
        matchedHardwareId: null,
        rejectionReason: `INF exige subsistema SUBSYS_${candidate.requiredSubsys.toUpperCase()}, divergente do dispositivo atual (${devSubsys ? `SUBSYS_${devSubsys}` : 'sem SUBSYS'}).`
      };
    }
  }

  // 3. Tenta correspondência em ordem de especificidade:
  //    (a) Hardware ID exato com SUBSYS, (b) Hardware ID exato sem SUBSYS, (c) Compatible ID
  let matchedHardwareId: string | null = null;
  let matchKind: HardwareMatchKind = 'none';

  for (const hw of deviceHwIds) {
    const hwSubsys = extractSubsysFromId(hw);
    for (const decl of normDeclared) {
      const declSubsys = extractSubsysFromId(decl);
      // Se o candidato declara um SUBSYS específico diferente do SUBSYS do dispositivo -> incompatível!
      if (declSubsys && dev.subsys && declSubsys !== dev.subsys.toUpperCase()) {
        return {
          compatible: false,
          matchKind: 'none',
          matchedHardwareId: null,
          rejectionReason: `Candidato restrito a SUBSYS_${declSubsys}, incompatível com SUBSYS_${dev.subsys.toUpperCase()} deste equipamento.`
        };
      }
      if (hw === decl) {
        matchedHardwareId = hw;
        matchKind = hwSubsys ? 'exact-subsys' : 'exact-hw-id';
        break;
      }
    }
    if (matchedHardwareId) break;
  }

  if (!matchedHardwareId) {
    for (const comp of deviceCompatIds) {
      if (normDeclared.includes(comp)) {
        matchedHardwareId = comp;
        matchKind = 'compatible-id';
        break;
      }
    }
  }

  if (!matchedHardwareId) {
    return {
      compatible: false,
      matchKind: 'none',
      matchedHardwareId: null,
      rejectionReason: `Hardware IDs do pacote (${normDeclared.slice(0, 2).join(', ')}) não correspondem aos Hardware/Compatible IDs do dispositivo.`
    };
  }

  // 4. Restrições de arquitetura e build do Windows
  if (
    candidate.supportedArch &&
    candidate.supportedArch.length > 0 &&
    (platform.windowsArch === 'unknown' ||
      platform.windowsArch === 'x86' ||
      !candidate.supportedArch.includes(platform.windowsArch))
  ) {
    return {
      compatible: false,
      matchKind,
      matchedHardwareId,
      rejectionReason: `Arquitetura do Windows (${platform.windowsArch}) não suportada pelo INF (${candidate.supportedArch.join('/')}).`
    };
  }

  if (
    candidate.minWindowsBuild &&
    platform.windowsBuild > 0 &&
    platform.windowsBuild < candidate.minWindowsBuild
  ) {
    return {
      compatible: false,
      matchKind,
      matchedHardwareId,
      rejectionReason: `Build do Windows (${platform.windowsBuild}) abaixo do mínimo exigido pelo pacote (${candidate.minWindowsBuild}).`
    };
  }

  // 5. Revisão da placa-mãe
  if (
    candidate.requiredBoardRevision &&
    platform.boardRevision &&
    !platform.boardRevision.toLowerCase().includes(candidate.requiredBoardRevision.toLowerCase())
  ) {
    return {
      compatible: false,
      matchKind,
      matchedHardwareId,
      rejectionReason: `Revisão da placa-mãe (${platform.boardRevision}) diverge da revisão exigida (${candidate.requiredBoardRevision}).`
    };
  }

  // 6. Restrição de ramo OEM: não misturar driver genérico de outro ramo em sistema OEM só por versão maior
  const isOemPlatform = platform.platformType === 'oem-laptop' || platform.platformType === 'oem-desktop';
  if (isOemPlatform && candidate.driverBranch && /^generic/i.test(candidate.driverBranch) && !candidate.isOemSpecific) {
    return {
      compatible: false,
      matchKind,
      matchedHardwareId,
      rejectionReason: `Ramo genérico (${candidate.driverBranch}) bloqueado em equipamento OEM (${platform.computerManufacturer ?? 'OEM'} ${platform.computerModel ?? ''}) para preservar personalizações do fabricante.`
    };
  }

  return {
    compatible: true,
    matchKind,
    matchedHardwareId,
    rejectionReason: null
  };
}

export interface MotherboardEvaluationContext {
  platform: ComputerPlatformIdentity;
  devices: readonly PnpDeviceRaw[];
  ignoredVersions: readonly IgnoredDriverVersionRecord[];
  onlineDiscoveryExecuted: boolean;
  wuaResponse: WuaSearchResponse | null;
  catalogResponsesByInstance: ReadonlyMap<string, CatalogSearchResponse>;
  oemResponsesByInstance: ReadonlyMap<string, OemSearchResponse>;
  vendorCatalog?: readonly MotherboardComponentPackage[];
}

/**
 * Avalia cada componente de placa-mãe cruzando todas as fontes consultadas
 * e produzindo um estado explicável, evidências e candidatos rejeitados.
 */
export function evaluateMotherboardDevices(ctx: MotherboardEvaluationContext): ResolvedDriverDevice[] {
  const {
    platform,
    devices,
    ignoredVersions,
    onlineDiscoveryExecuted,
    wuaResponse,
    catalogResponsesByInstance,
    oemResponsesByInstance,
    vendorCatalog = MOTHERBOARD_COMPONENT_CATALOG
  } = ctx;

  const portal = getOemSupportPortal(platform);
  const boardProfile = findMotherboardProfile(platform);
  const boardRevisionUnknown = isUnknownBoardRevision(platform.boardRevision);
  const isOem = platform.platformType === 'oem-laptop' || platform.platformType === 'oem-desktop';
  const now = Date.now();
  const result: ResolvedDriverDevice[] = [];

  for (const dev of devices) {
    const category = classifyComponentCategory(dev);
    if (!category) continue;

    const deviceHwIds = buildOrderedHardwareIds(dev);
    const deviceCompatIds = dev.compatibleIds.map(normalizeHardwareId);
    const primaryHwId = deviceHwIds[0] ?? dev.instanceId;
    const nativeDriver = isWindowsNativeDriver(dev);

    const deviceId = `mb-${category}-${dev.ven ?? dev.vid ?? 'gen'}-${dev.dev ?? dev.pid ?? dev.instanceId.slice(-8)}`
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, '');

    // Política obrigatória: Armazenamento/boot é SEMPRE Somente inventário (mesmo que alguma fonte devolva candidato!)
    if (category === 'storage') {
      const analysis: DriverCompatibilityAnalysis = {
        consultedSources: [
          toSourceSummary(
            'oem-catalog',
            'Política de proteção de boot/armazenamento',
            'not-consulted',
            now,
            0,
            'Controladores críticos de armazenamento e boot (SATA, AHCI, RAID, VMD, NVMe, Storage Spaces) ficam fora da fila automática por política do CoreShift.'
          )
        ],
        matchedHardwareId: primaryHwId,
        matchKind: 'none',
        isWindowsNativeDriver: nativeDriver,
        decisionReason:
          'Política do produto: controladores de armazenamento e boot permanecem em Somente inventário mesmo que fontes externas listem candidatos.',
        missingEvidence: null,
        recommendedAction: 'Apenas monitoramento de inventário. Alterações devem ser validadas separadamente.',
        rejectedCandidates: [],
        diagnosticCodes: ['STORAGE_BOOT_PROTECTED', ...(nativeDriver ? (['INBOX_DRIVER'] as const) : [])],
        signatureTrustNote: 'Validação de pacote não aplicável (somente inventário).'
      };

      result.push({
        deviceId,
        instanceId: dev.instanceId,
        tab: 'motherboard',
        category: 'storage',
        brand: dev.driverProvider ?? dev.manufacturer,
        displayName: dev.name,
        hardwareIdSummary: primaryHwId,
        busType: dev.busType,
        driverVersion: dev.driverVersion,
        driverProvider: dev.driverProvider,
        driverInfName: dev.driverInfName,
        problemCode: dev.problemCode,
        status: 'inventory-only',
        statusSummary:
          'Somente inventário: controladores críticos de armazenamento/boot são preservados fora da fila automática, mesmo que fontes externas retornem candidatos.',
        requiresModelConfirmation: false,
        confirmedModelId: null,
        ambiguousModelOptions: [],
        offers: [],
        analysis
      });
      continue;
    }

    // Áudio HDMI / DisplayPort de GPU (ex.: HDAUDIO\FUNC_01&VEN_1002&DEV_AA01) -> encaminhar para Drivers de vídeo!
    if (category === 'gpu-audio') {
      const analysis: DriverCompatibilityAnalysis = {
        consultedSources: [
          toSourceSummary(
            'vendor-catalog',
            'Associação PnP / HDAUDIO de GPU',
            'ok',
            now,
            0,
            `ID ${primaryHwId} identificado como controlador de áudio HDMI/DisplayPort integrado à GPU, gerenciado pelo pacote de driver de vídeo.`,
            false,
            { scopeOrId: primaryHwId, code: 'GPU_AUDIO_DELEGATED' }
          )
        ],
        matchedHardwareId: primaryHwId,
        matchKind: 'exact-hw-id',
        isWindowsNativeDriver: nativeDriver,
        decisionReason:
          'Áudio HDMI/DisplayPort pertencente ao adaptador gráfico (GPU). Atualizações desse componente são distribuídas junto ao pacote de driver da placa de vídeo e avaliadas separadamente do áudio integrado da placa-mãe.',
        missingEvidence: null,
        recommendedAction: 'Abra a aba "Drivers de vídeo (GPU)" para verificar atualizações do pacote gráfico.',
        rejectedCandidates: [],
        diagnosticCodes: ['GPU_AUDIO_DELEGATED'],
        signatureTrustNote: 'Gerenciado pelo fluxo oficial de Drivers de vídeo (AMD Adrenalin / NVIDIA / Intel).'
      };

      result.push({
        deviceId,
        instanceId: dev.instanceId,
        tab: 'motherboard',
        category: 'gpu-audio',
        brand: dev.driverProvider ?? dev.manufacturer,
        displayName: dev.name,
        hardwareIdSummary: primaryHwId,
        busType: dev.busType,
        driverVersion: dev.driverVersion,
        driverProvider: dev.driverProvider,
        driverInfName: dev.driverInfName,
        problemCode: dev.problemCode,
        status: 'gpu-audio-redirect',
        statusSummary:
          'Áudio HDMI/DisplayPort da GPU: gerenciado pelo pacote de driver de vídeo (use a aba Drivers de vídeo). Avaliado separadamente do áudio integrado da placa-mãe.',
        requiresModelConfirmation: false,
        confirmedModelId: null,
        ambiguousModelOptions: [],
        offers: [],
        analysis
      });
      continue;
    }

    // Reúne fontes consultadas para este dispositivo
    const consultedSources: SourceQueryResult[] = [];
    const rawCandidates: ExternalDriverCandidate[] = [];
    const rejectedCandidates: RejectedCandidateSummary[] = [];

    // 1. Fonte OEM / Suporte do modelo exato
    const oemResp = oemResponsesByInstance.get(dev.instanceId);
    if (oemResp) {
      consultedSources.push(
        toSourceSummary(
          'oem-catalog',
          oemResp.portalLabel,
          oemResp.status,
          oemResp.consultedAt,
          oemResp.candidates.length,
          oemResp.detail,
          oemResp.fromCache
        )
      );
      rawCandidates.push(...oemResp.candidates);
    } else {
      consultedSources.push(
        toSourceSummary(
          'oem-catalog',
          portal.label,
          'not-consulted',
          now,
          0,
          `Consulta manual disponível em ${portal.label}.`
        )
      );
    }

    // 2. Fonte Windows Update Agent (WUA)
    if (wuaResponse) {
      const relevantWua = wuaResponse.candidates.filter((c) => {
        if (c.declaredHardwareIds.length === 0) {
          // Candidato só por nome relacionado a este dispositivo -> incluir para registrar rejeição explicável
          return c.title.toLowerCase().includes(dev.name.toLowerCase().slice(0, 12));
        }
        return c.declaredHardwareIds.some((h) => {
          const nh = normalizeHardwareId(h);
          return deviceHwIds.includes(nh) || deviceCompatIds.includes(nh);
        });
      });

      consultedSources.push(
        toSourceSummary(
          'windows-update-agent',
          'Windows Update Agent',
          wuaResponse.status === 'ok' && relevantWua.length === 0 ? 'no-results' : wuaResponse.status,
          wuaResponse.consultedAt,
          relevantWua.length,
          wuaResponse.status === 'ok' && relevantWua.length === 0
            ? 'Windows Update Agent respondeu sem atualizações pendentes para este dispositivo.'
            : wuaResponse.detail,
          wuaResponse.fromCache
        )
      );
      rawCandidates.push(...relevantWua);
    } else {
      consultedSources.push(
        toSourceSummary(
          'windows-update-agent',
          'Windows Update Agent',
          'not-consulted',
          now,
          0,
          'Ainda não consultado. Clique em "Buscar atualizações nas fontes oficiais" para consultar o Windows Update.'
        )
      );
    }

    // 3. Fonte Microsoft Update Catalog
    const catResp = catalogResponsesByInstance.get(dev.instanceId);
    if (catResp) {
      consultedSources.push(
        toSourceSummary(
          'microsoft-update-catalog',
          'Microsoft Update Catalog',
          catResp.status,
          catResp.consultedAt,
          catResp.candidates.length,
          catResp.detail,
          catResp.fromCache
        )
      );
      rawCandidates.push(...catResp.candidates);
    } else {
      consultedSources.push(
        toSourceSummary(
          'microsoft-update-catalog',
          'Microsoft Update Catalog',
          'not-consulted',
          now,
          0,
          'Consulta complementar sob demanda via Hardware ID.'
        )
      );
    }

    // 4. Catálogo local de fornecedor de chip (Intel, AMD, Realtek, MediaTek, Qualcomm)
    const idVendor = dev.ven ?? dev.vid;
    const idDevice = dev.dev ?? dev.pid;
    const matchedLocalPkg =
      idVendor && idDevice
        ? vendorCatalog.find(
            (p) =>
              p.category === category &&
              p.ven.toUpperCase() === idVendor.toUpperCase() &&
              p.devs.some((d) => d.toUpperCase() === idDevice.toUpperCase())
          )
        : undefined;

    consultedSources.push(
      toSourceSummary(
        'vendor-catalog',
        'Catálogo verificado de fornecedores',
        matchedLocalPkg ? 'ok' : 'no-results',
        now,
        matchedLocalPkg ? 1 : 0,
        matchedLocalPkg
          ? `Entrada verificada encontrada (${matchedLocalPkg.title}).`
          : `Sem pacote automatizado local para ${primaryHwId}.`
      )
    );

    if (matchedLocalPkg) {
      rawCandidates.push({
        candidateId: matchedLocalPkg.offerId,
        source: 'vendor-catalog',
        sourceLabel: matchedLocalPkg.sourceLabel,
        title: matchedLocalPkg.title,
        version: matchedLocalPkg.proposedVersion,
        releaseDate: null,
        declaredHardwareIds: [primaryHwId],
        requiredSubsys: matchedLocalPkg.requiredSubsys?.[0] ?? null,
        supportedArch: matchedLocalPkg.supportedArch,
        minWindowsBuild: matchedLocalPkg.minWindowsBuild,
        requiredBoardRevision: matchedLocalPkg.requiredBoardRevision ?? null,
        driverBranch: matchedLocalPkg.blockOnOemPlatform ? 'generic-vendor' : 'oem-compatible',
        isOemSpecific: !matchedLocalPkg.blockOnOemPlatform,
        infMetadataValidated: matchedLocalPkg.delivery === 'assisted-inf' || matchedLocalPkg.delivery === 'assisted-exe',
        sourceUrl: matchedLocalPkg.sourceUrl,
        downloadUrl: matchedLocalPkg.downloadUrl,
        expectedPublisher: matchedLocalPkg.expectedPublisher,
        expectedSha256: matchedLocalPkg.expectedSha256,
        signatureTrustMode: matchedLocalPkg.signatureTrustMode,
        requiresReboot: matchedLocalPkg.requiresReboot
      });
    }

    // Avalia cada candidato com regras estritas de Hardware ID, SUBSYS, INF e ramo OEM
    const acceptedOffers: DriverOffer[] = [];
    let bestMatchKind: HardwareMatchKind = 'none';
    let bestMatchedHwId: string | null = null;
    let sawNameOnlyRejected = false;
    let hasUnvalidatedCatalogCandidate = false;

    for (const cand of rawCandidates) {
      const ev = evaluateCandidateAgainstDevice(cand, dev, platform, deviceHwIds, deviceCompatIds);
      if (!ev.compatible) {
        if (ev.matchKind === 'name-only-rejected') sawNameOnlyRejected = true;
        rejectedCandidates.push({
          source: cand.source,
          title: cand.title,
          proposedVersion: cand.version,
          reason: ev.rejectionReason ?? 'Incompatível com o dispositivo.'
        });
        continue;
      }

      const cmp = compareVersions(dev.driverVersion, cand.version);
      const isNewer = dev.problemCode !== 0 || !dev.driverVersion || cmp === null || cmp < 0;
      if (!isNewer) {
        continue;
      }

      if (cand.source === 'microsoft-update-catalog' && !cand.infMetadataValidated) {
        hasUnvalidatedCatalogCandidate = true;
      }

      const ignored = ignoredVersions.some(
        (i) =>
          i.deviceInstanceId.toLowerCase() === dev.instanceId.toLowerCase() &&
          i.offerId === cand.candidateId &&
          i.version === (cand.version ?? 'manual')
      );

      const hasCompleteZipPackage = Boolean(
        cand.downloadUrl && cand.downloadUrl.toLowerCase().split('?')[0]?.endsWith('.zip')
      );
      const canAssist =
        !ignored &&
        cand.infMetadataValidated &&
        hasCompleteZipPackage &&
        Boolean(cand.expectedPublisher);

      bestMatchKind = ev.matchKind;
      bestMatchedHwId = ev.matchedHardwareId;

      acceptedOffers.push({
        offerId: cand.candidateId,
        kind: 'device-driver',
        delivery: canAssist ? 'assisted-inf' : 'manual-link',
        actionLabel: canAssist ? (dev.driverVersion ? 'Atualizar' : 'Instalar') : 'Consultar página oficial',
        title: cand.title,
        sourceLabel: cand.sourceLabel,
        sourceUrl: cand.sourceUrl,
        downloadUrl: cand.downloadUrl,
        expectedPublisher: cand.expectedPublisher,
        expectedSha256: cand.expectedSha256,
        signatureTrustMode: cand.signatureTrustMode,
        installerArgs: [],
        currentVersion: dev.driverVersion,
        proposedVersion: cand.version,
        requiresAdmin: true,
        requiresReboot: cand.requiresReboot,
        isNetworkDisruptive: category === 'ethernet' || category === 'wifi' || category === 'bluetooth',
        selectable: canAssist,
        ignored,
        matchedHardwareId: ev.matchedHardwareId,
        discoverySource: cand.source,
        compatibilityReason: `Correspondência ${ev.matchKind === 'exact-subsys' ? 'exata com SUBSYS' : ev.matchKind === 'exact-hw-id' ? 'exata por Hardware ID' : 'por Compatible ID'} (${ev.matchedHardwareId}) via ${cand.sourceLabel}.${cand.infMetadataValidated ? ' Metadados do INF/restrições validados.' : ' Metadados completos do INF pendentes de validação — disponibilizado para consulta manual.'}`
      });
    }

    // Detecta separação explícita entre versão de suíte de chipset e versão de driver individual (AMD GPIO / SMBUS / PCI / PSP e Intel MEI)
    const isAmdChipsetSubcomponent =
      /AMD.*(GPIO|SMBUS|PSP|\bPCI\b)/i.test(dev.name) ||
      /VEN_AMDI&DEV_(F030|0030)|AMDI0030|VEN_1022&DEV_(790B|145A|1480|14D8|1630)/i.test(primaryHwId);
    const isIntelMei = /Intel.*Management Engine Interface|\bHECI\b|VEN_8086&DEV_(7AE8|51E0|7A68|A360)/i.test(
      `${dev.name} ${primaryHwId}`
    );

    let versionScopeNote: string | null = null;
    if (isAmdChipsetSubcomponent) {
      const suiteVer = boardProfile?.knownSuiteComponents?.suiteVersion ?? '6.10.17.152';
      versionScopeNote = `A versão da suíte AMD Chipset (${suiteVer}) não deve ser comparada diretamente à versão do driver individual (${dev.name}: ${dev.driverVersion ?? 'n/d'}).`;
      // Remove falso positivo de comparação numérica entre driver individual (ex.: SMBUS 2.0.0.26) e número da suíte (6.10.17.152)
      for (let i = acceptedOffers.length - 1; i >= 0; i--) {
        if (acceptedOffers[i]!.offerId === 'amd-chipset-official') {
          acceptedOffers.splice(i, 1);
        }
      }
    } else if (isIntelMei) {
      versionScopeNote =
        'Este componente é o driver do Intel Management Engine Interface (MEI). Atualizações de firmware do Management Engine são separadas e permanecem apenas como consulta oficial.';
    }

    if (isAmdChipsetSubcomponent && boardProfile) {
      acceptedOffers.push({
        offerId: `amd-chipset-${boardProfile.profileId}-${deviceId}`,
        kind: 'device-driver',
        delivery: 'manual-link',
        actionLabel: 'Consultar página oficial',
        title: `AMD Chipset Drivers (${boardProfile.chipsetFamily}) — componente ${dev.name}`,
        sourceLabel: `${boardProfile.chipsetVendorName} Oficial (${boardProfile.chipsetFamily})`,
        sourceUrl: boardProfile.chipsetSupportUrl,
        downloadUrl: null,
        expectedPublisher: 'Advanced Micro Devices, Inc.',
        expectedSha256: null,
        installerArgs: [],
        currentVersion: dev.driverVersion,
        proposedVersion: null,
        requiresAdmin: true,
        requiresReboot: true,
        isNetworkDisruptive: false,
        selectable: false,
        ignored: false,
        matchedHardwareId: primaryHwId,
        discoverySource: 'vendor-catalog',
        compatibilityReason: `${versionScopeNote ?? ''} Consulte a página oficial de chipset AMD ou o suporte da revisão exata da placa-mãe.`
      });
    }

    // Sempre oferece links oficiais de consulta manual (OEM + Microsoft Update Catalog por HWID) quando não há oferta assistida
    const catalogManualUrl = catResp?.manualSearchUrl ?? buildCatalogSearchUrl(primaryHwId);
    if (!acceptedOffers.some((o) => o.selectable)) {
      acceptedOffers.push({
        offerId: `manual-oem-${deviceId}`,
        kind: 'device-driver',
        delivery: 'manual-link',
        actionLabel: 'Consultar página oficial',
        title: `${portal.label} — ${dev.name}`,
        sourceLabel: portal.label,
        sourceUrl: portal.url,
        downloadUrl: null,
        expectedPublisher: null,
        expectedSha256: null,
        installerArgs: [],
        currentVersion: dev.driverVersion,
        proposedVersion: null,
        requiresAdmin: true,
        requiresReboot: false,
        isNetworkDisruptive: category === 'ethernet' || category === 'wifi' || category === 'bluetooth',
        selectable: false,
        ignored: false,
        matchedHardwareId: primaryHwId,
        discoverySource: 'oem-catalog',
        compatibilityReason: isOem
          ? `Equipamento OEM (${platform.computerManufacturer ?? ''} ${platform.computerModel ?? ''}). Priorize o suporte oficial do modelo exato.`
          : boardRevisionUnknown
            ? `Revisão da placa-mãe não informada no SMBIOS ("${platform.boardRevision ?? 'x.x'}"). Confirme a revisão física na placa antes de baixar drivers específicos.`
            : `Priorize o suporte oficial da placa-mãe (${platform.boardManufacturer ?? ''} ${platform.boardProduct ?? ''} rev. ${platform.boardRevision}).`
      });

      acceptedOffers.push({
        offerId: `manual-muc-${deviceId}`,
        kind: 'device-driver',
        delivery: 'manual-link',
        actionLabel: 'Consultar página oficial',
        title: `Pesquisar ${primaryHwId} no Microsoft Update Catalog`,
        sourceLabel: 'Microsoft Update Catalog (Consulta manual disponível)',
        sourceUrl: catalogManualUrl,
        downloadUrl: null,
        expectedPublisher: null,
        expectedSha256: null,
        installerArgs: [],
        currentVersion: dev.driverVersion,
        proposedVersion: null,
        requiresAdmin: true,
        requiresReboot: false,
        isNetworkDisruptive: false,
        selectable: false,
        ignored: false,
        matchedHardwareId: primaryHwId,
        discoverySource: 'microsoft-update-catalog',
        compatibilityReason: `Pesquisa direta filtrada pelo Hardware ID mais específico (${primaryHwId}).`
      });
    }

    // Decisão explicável do estado final do dispositivo
    const pertinentExternalSources = consultedSources.filter((s) => s.source !== 'vendor-catalog');
    const respondedSources = pertinentExternalSources.filter(
      (s) => s.status === 'ok' || s.status === 'no-results'
    );
    const failedExternalSources = pertinentExternalSources.filter(
      (s) => s.status === 'unavailable' || s.status === 'timeout' || s.status === 'policy-blocked'
    );
    const unavailableSources = pertinentExternalSources.filter(
      (s) =>
        s.status === 'unavailable' ||
        s.status === 'timeout' ||
        s.status === 'policy-blocked' ||
        s.status === 'inconclusive' ||
        s.status === 'not-consulted'
    );

    const hasApplicableUpdate = acceptedOffers.some(
      (o) => !o.ignored && Boolean(o.proposedVersion) && o.discoverySource !== 'oem-catalog' || (o.discoverySource === 'oem-catalog' && Boolean(o.proposedVersion))
    );

    const diagnosticCodes: DriverDiagnosticCode[] = [];
    if (boardRevisionUnknown && !isOem) diagnosticCodes.push('OEM_REVISION_UNKNOWN');
    if (nativeDriver) diagnosticCodes.push('INBOX_DRIVER');
    if (versionScopeNote) diagnosticCodes.push('SUITE_VS_DRIVER_VERSION_SEPARATED');

    let status: DriverDeviceStatus;
    let statusSummary: string;
    let decisionReason: string;
    let missingEvidence: string | null = null;
    let recommendedAction: string | null = null;

    if (dev.problemCode !== 0 || !dev.driverVersion) {
      status = 'missing-driver';
      statusSummary = `Driver ausente ou com código de erro ${dev.problemCode}.`;
      decisionReason = `Windows reportou código de problema ${dev.problemCode} para ${primaryHwId}.`;
      recommendedAction = `Consulte ${portal.label} ou execute a busca nas fontes oficiais.`;
    } else if (hasApplicableUpdate) {
      status = 'update-available';
      diagnosticCodes.push('COMPATIBLE_MATCH');
      const top = acceptedOffers.find((o) => Boolean(o.proposedVersion))!;
      statusSummary = `Atualização compatível encontrada (${dev.driverVersion} → ${top.proposedVersion}) via ${top.sourceLabel}.`;
      decisionReason = top.compatibilityReason;
      recommendedAction = top.selectable
        ? 'Selecione a oferta e confirme a instalação assistida.'
        : 'Consulte a página oficial informada para baixar o pacote validado.';
    } else if (rejectedCandidates.length > 0) {
      status = 'incompatible-candidate';
      for (const r of rejectedCandidates) {
        if (/SUBSYS/i.test(r.reason)) diagnosticCodes.push('SUBSYSTEM_MISMATCH');
        else if (/apenas no nome/i.test(r.reason)) diagnosticCodes.push('NAME_ONLY_REJECTED');
        else if (/ramo/i.test(r.reason)) diagnosticCodes.push('DRIVER_BRANCH_MISMATCH');
        else diagnosticCodes.push('HARDWARE_ID_MISMATCH');
      }
      statusSummary = `Candidato(s) rejeitado(s) por incompatibilidade comprovada: ${rejectedCandidates[0]!.reason}`;
      decisionReason = `${rejectedCandidates.length} candidato(s) avaliado(s) e recusado(s): ${rejectedCandidates.map((r) => `${r.title} (${r.reason})`).join(' | ')}`;
      recommendedAction = `Mantenha o driver atual (${dev.driverVersion}) ou consulte ${portal.label}.`;
    } else if (nativeDriver) {
      status = 'windows-native-driver';
      const srcNote =
        respondedSources.length > 0
          ? `Fontes consultadas (${respondedSources.map((s) => s.label).join(', ')}) não indicaram pacote mais recente.`
          : unavailableSources.length > 0
            ? `Fontes externas: ${unavailableSources.map((s) => `${s.label} (${s.status})`).join(', ')}.`
            : 'Nenhuma oferta adicional encontrada.';
      statusSummary = `Driver nativo do Windows em uso (${dev.driverInfName} / ${dev.driverVersion}). ${srcNote}`;
      decisionReason = `Identificado positivamente como driver integrado da Microsoft (${dev.driverInfName}). ${srcNote}`;
      recommendedAction = onlineDiscoveryExecuted
        ? 'Nenhuma ação necessária; o Windows mantém este controlador via Windows Update.'
        : 'Clique em "Buscar atualizações nas fontes oficiais" para verificar se o Windows Update oferece revisão mais nova.';
    } else if (!onlineDiscoveryExecuted) {
      status = 'awaiting-query';
      diagnosticCodes.push('SOURCE_NOT_RUN');
      missingEvidence = 'As fontes oficiais sob demanda (Windows Update Agent e Microsoft Update Catalog) ainda não foram consultadas nesta sessão.';
      recommendedAction = 'Clique em "Buscar atualizações nas fontes oficiais" para consultar o Windows Update e o Microsoft Update Catalog.';
      statusSummary = 'Aguardando consulta: clique em "Buscar atualizações nas fontes oficiais" para verificar ofertas para este dispositivo.';
      decisionReason = 'Inventário local concluído. Fontes externas ainda não consultadas nesta sessão.';
    } else if (respondedSources.length > 0 && !hasUnvalidatedCatalogCandidate) {
      status = 'no-update-found';
      diagnosticCodes.push('NO_APPLICABLE_OFFER');
      const unavailText =
        unavailableSources.length > 0
          ? ` Outras fontes sem resposta/indisponíveis: ${unavailableSources.map((s) => `${s.label} (${s.status})`).join(', ')}.`
          : '';
      statusSummary = `Sem atualização nas fontes consultadas (${respondedSources.map((s) => s.label).join(', ')}).${unavailText}`;
      decisionReason = `Pelo menos uma fonte pertinente respondeu sem oferta mais recente para ${primaryHwId}.${unavailText}`;
      recommendedAction =
        unavailableSources.length > 0
          ? `Opcionalmente consulte ${portal.label} ou repita a busca mais tarde.`
          : 'Driver atual mantido.';
    } else if (failedExternalSources.length > 0 && respondedSources.length === 0 && !hasUnvalidatedCatalogCandidate) {
      status = 'inconclusive';
      if (failedExternalSources.some((s) => s.status === 'timeout')) diagnosticCodes.push('SOURCE_TIMEOUT');
      if (failedExternalSources.some((s) => s.status === 'policy-blocked')) diagnosticCodes.push('SOURCE_POLICY_BLOCKED');
      if (failedExternalSources.some((s) => s.status === 'unavailable')) diagnosticCodes.push('SOURCE_UNAVAILABLE');
      missingEvidence = `Nenhuma fonte externa pertinente respondeu com evidência conclusiva (${unavailableSources.map((s) => `${s.label}: ${s.status}`).join('; ')}).`;
      recommendedAction = `Consulte ${portal.label}, abra a pesquisa no Microsoft Update Catalog ou repita a busca.`;
      statusSummary = `Compatibilidade inconclusiva: ${missingEvidence}`;
      decisionReason = missingEvidence;
    } else {
      status = 'inconclusive';
      diagnosticCodes.push('PENDING_INF_VALIDATION');
      missingEvidence = hasUnvalidatedCatalogCandidate
        ? 'O Microsoft Update Catalog retornou candidatos, mas os metadados completos da seção de modelos do INF não puderam ser validados automaticamente.'
        : `Nenhuma fonte externa pertinente respondeu com evidência conclusiva (${unavailableSources.map((s) => `${s.label}: ${s.status}`).join('; ')}).`;
      recommendedAction = `Consulte ${portal.label}, abra a pesquisa no Microsoft Update Catalog ou repita a busca.`;
      statusSummary = `Compatibilidade inconclusiva: ${missingEvidence}`;
      decisionReason = missingEvidence;
    }

    const analysis: DriverCompatibilityAnalysis = {
      consultedSources,
      matchedHardwareId: bestMatchedHwId ?? primaryHwId,
      matchKind: sawNameOnlyRejected && bestMatchKind === 'none' ? 'name-only-rejected' : bestMatchKind,
      isWindowsNativeDriver: nativeDriver,
      decisionReason,
      missingEvidence,
      recommendedAction,
      rejectedCandidates,
      diagnosticCodes: Array.from(new Set(diagnosticCodes)),
      versionScopeNote,
      signatureTrustNote:
        'A confiança do pacote (assinatura Authenticode, publicador e SHA-256) é validada separadamente antes de qualquer execução e não substitui a compatibilidade de Hardware ID/INF.'
    };

    result.push({
      deviceId,
      instanceId: dev.instanceId,
      tab: 'motherboard',
      category,
      brand: dev.driverProvider ?? dev.manufacturer,
      displayName: dev.name,
      hardwareIdSummary: primaryHwId,
      busType: dev.busType,
      driverVersion: dev.driverVersion,
      driverProvider: dev.driverProvider,
      driverInfName: dev.driverInfName,
      problemCode: dev.problemCode,
      status,
      statusSummary,
      requiresModelConfirmation: false,
      confirmedModelId: null,
      ambiguousModelOptions: [],
      offers: acceptedOffers,
      analysis
    });
  }

  return result;
}
