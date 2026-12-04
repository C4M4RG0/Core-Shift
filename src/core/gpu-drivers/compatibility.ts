import type { BoardInfo, GpuInfo, OsInfo } from '@shared/types/system';
import type {
  GpuAdapterDriverReport,
  GpuCompatibilityDecision,
  GpuDriverBranch,
  GpuDriverOffer,
  GpuSoftwarePresence,
  GpuVersionComparison,
  PciHardwareIds
} from '@shared/types/gpu-drivers';

export const AMD_SUPPORT_URL = 'https://www.amd.com/pt/support/download/drivers.html';
export const NVIDIA_DRIVERS_URL = 'https://www.nvidia.com/pt-br/drivers/';
export const NVIDIA_APP_URL = 'https://www.nvidia.com/pt-br/software/nvidia-app/';

export const OFFICIAL_GPU_DOWNLOAD_HOSTS = [
  'drivers.amd.com',
  'www.amd.com',
  'us.download.nvidia.com',
  'international.download.nvidia.com',
  'download.nvidia.com',
  'www.nvidia.com'
] as const;

export interface OfficialPackageDescriptor {
  offerId: string;
  title: string;
  packageType: 'driver+software' | 'software-only' | 'driver-only' | 'manual-page';
  branch: GpuDriverBranch;
  version: string | null;
  releaseDate: string | null;
  sourceLabel: string;
  officialPageUrl: string;
  downloadUrl: string | null;
  expectedSha256: string | null;
  expectedPublisher: string;
  installerArgs: string[];
  notes?: string[];
  manualOnlyReason?: string | null;
}

export interface OfficialFeedLookupResult {
  driverPackage: OfficialPackageDescriptor | null;
  appPackage: OfficialPackageDescriptor | null;
  manualFallbackUrl: string;
  sourceUnavailableReason?: string | null;
}

export interface GpuDriverFeedProvider {
  lookup(params: {
    vendor: 'AMD' | 'NVIDIA';
    gpuName: string;
    pnpIds: PciHardwareIds;
    appSupported: boolean;
    isLegacy: boolean;
    isProfessional: boolean;
    isOem: boolean;
    os: OsInfo;
  }): Promise<OfficialFeedLookupResult>;
}

/**
 * Provedor padrão honesto: como os portais AMD/NVIDIA não publicam API JSON aberta
 * sem proteção anti-bot para todos os modelos, entrega o fluxo manual com links oficiais
 * validados (sem scraping frágil e sem inventar versões).
 */
export class DefaultOfficialFeedProvider implements GpuDriverFeedProvider {
  async lookup(params: {
    vendor: 'AMD' | 'NVIDIA';
    gpuName: string;
    pnpIds: PciHardwareIds;
    appSupported: boolean;
    isLegacy: boolean;
    isProfessional: boolean;
    isOem: boolean;
    os: OsInfo;
  }): Promise<OfficialFeedLookupResult> {
    if (params.vendor === 'AMD') {
      return {
        driverPackage: null,
        appPackage: null,
        manualFallbackUrl: AMD_SUPPORT_URL,
        sourceUnavailableReason:
          'O portal oficial da AMD não expõe catálogo estruturado aberto por ID de hardware. Use o link oficial da AMD para baixar o pacote recomendado.'
      };
    }

    return {
      driverPackage: null,
      appPackage: params.appSupported
        ? {
            offerId: 'nvidia-app-official-page',
            title: 'NVIDIA App (página oficial)',
            packageType: 'software-only',
            branch: 'recommended',
            version: null,
            releaseDate: null,
            sourceLabel: 'NVIDIA Oficial',
            officialPageUrl: NVIDIA_APP_URL,
            downloadUrl: null,
            expectedSha256: null,
            expectedPublisher: 'NVIDIA Corporation',
            installerArgs: [],
            notes: ['Baixe o instalador oficial diretamente pela página do NVIDIA App.'],
            manualOnlyReason:
              'Download manual pela página oficial do NVIDIA App para preservar a seleção de versão mais recente.'
          }
        : null,
      manualFallbackUrl: NVIDIA_DRIVERS_URL,
      sourceUnavailableReason:
        'A busca oficial de drivers NVIDIA requer seleção no portal oficial. Use o link oficial ou o NVIDIA App para consultar a versão mais recente.'
    };
  }
}

const KNOWN_OEM_MANUFACTURERS = [
  'dell',
  'lenovo',
  'hp',
  'hewlett-packard',
  'acer',
  'asus',
  'msi',
  'razer',
  'alienware',
  'samsung',
  'lg',
  'huawei',
  'apple',
  'gigabyte',
  'clevo',
  'tongfang',
  'avell'
];

export function parsePciHardwareIds(pnpDeviceId: string | null | undefined): PciHardwareIds {
  if (!pnpDeviceId) {
    return { ven: null, dev: null, subsys: null, rev: null, raw: null };
  }
  const ven = pnpDeviceId.match(/VEN_([0-9A-Fa-f]{4})/)?.[1]?.toUpperCase() ?? null;
  const dev = pnpDeviceId.match(/DEV_([0-9A-Fa-f]{4})/)?.[1]?.toUpperCase() ?? null;
  const subsys = pnpDeviceId.match(/SUBSYS_([0-9A-Fa-f]{8})/)?.[1]?.toUpperCase() ?? null;
  const rev = pnpDeviceId.match(/REV_([0-9A-Fa-f]{2})/)?.[1]?.toUpperCase() ?? null;
  return { ven, dev, subsys, rev, raw: pnpDeviceId };
}

/**
 * Normaliza a versão WDDM do Windows da NVIDIA (ex.: "32.0.15.6636" -> "566.36").
 */
export function normalizeNvidiaDriverVersion(winVersion: string | null | undefined): string | null {
  if (!winVersion) return null;
  const trimmed = winVersion.trim();
  // Já está no formato comercial (ex.: "566.36" ou "474.11")
  if (/^\d{3}\.\d{2}$/.test(trimmed)) return trimmed;

  // Formato WDDM: A.B.CC.DDDD (últimos 5 dígitos -> XXX.XX)
  const parts = trimmed.split('.');
  if (parts.length === 4) {
    const digits = `${parts[2]!.slice(-1)}${parts[3]!.padStart(4, '0')}`;
    if (/^\d{5}$/.test(digits)) {
      return `${digits.slice(0, 3)}.${digits.slice(3)}`;
    }
  }
  return null;
}

/**
 * Normaliza a versão comercial do AMD Software (ex.: "24.10.1" ou "25.3.1").
 * Não converte número interno WDDM sem tabela oficial para evitar falsas equivalências.
 */
export function normalizeAmdCommercialVersion(softwareVersion: string | null | undefined): string | null {
  if (!softwareVersion) return null;
  const m = softwareVersion.trim().match(/^(\d{2}\.\d{1,2}(?:\.\d{1,2})?)/);
  return m?.[1] ?? null;
}

/**
 * Compara duas versões normalizadas (ex.: "566.36" vs "572.16" ou "24.10.1" vs "25.3.1").
 */
export function compareNormalizedVersions(
  installed: string | null,
  proposed: string | null
): GpuVersionComparison {
  if (!installed || !proposed) return 'inconclusive';
  const a = installed.split('.').map((n) => Number.parseInt(n, 10));
  const b = proposed.split('.').map((n) => Number.parseInt(n, 10));
  if (a.some(Number.isNaN) || b.some(Number.isNaN)) return 'inconclusive';

  const len = Math.max(a.length, b.length);
  for (let i = 0; i < len; i++) {
    const va = a[i] ?? 0;
    const vb = b[i] ?? 0;
    if (va < vb) return 'outdated';
    if (va > vb) return 'up-to-date';
  }
  return 'up-to-date';
}

export interface GpuSupportClassification {
  vendor: 'AMD' | 'NVIDIA' | 'OTHER';
  appSupported: boolean;
  isLegacy: boolean;
  isProfessional: boolean;
  isIntegrated: boolean;
  isAmbiguous: boolean;
  reason: string;
}

export function classifyGpuSupport(gpu: GpuInfo, pnpIds: PciHardwareIds): GpuSupportClassification {
  const name = gpu.name || '';

  // Identificação primária por PCI VEN, complementada pelo nome comercial
  const isNvidia = pnpIds.ven === '10DE' || (pnpIds.ven === null && /nvidia|geforce|quadro|tesla|rtx|gtx/i.test(name));
  const isAmd = pnpIds.ven === '1002' || (pnpIds.ven === null && /\bamd\b|radeon|firepro/i.test(name));

  if (!isNvidia && !isAmd) {
    return {
      vendor: 'OTHER',
      appSupported: false,
      isLegacy: false,
      isProfessional: false,
      isIntegrated: /intel|uhd|iris|microsoft basic/i.test(name),
      isAmbiguous: false,
      reason: `Fabricante "${gpu.vendor}" fora do escopo de instalação assistida AMD/NVIDIA.`
    };
  }

  if (isNvidia) {
    const isProfessional = /\b(Quadro|Tesla|NVS|RTX\s*A\d{3,4}|RTX\s*\d{4}\s*Ada|RTX\s*PRO)\b/i.test(name);
    const isModernAppSupported = /\b(RTX\s*[2-9]\d{3}|GTX\s*(16|10|9)\d{2}|MX\s*[1-5]\d{2}|TITAN\s*(X|Xp|V|RTX))\b/i.test(
      name
    );
    const isLegacy =
      !isModernAppSupported &&
      /\b(GTX\s*[4-8]\d{2}|GT\s*[4-7]\d{2}|GeForce\s*[2-8]\d{2}|GeForce\s*9\d{3}|Quadro\s*K\d+)/i.test(name);

    const isAmbiguous = !isProfessional && !isModernAppSupported && !isLegacy;
    return {
      vendor: 'NVIDIA',
      appSupported: isModernAppSupported && !isProfessional,
      isLegacy,
      isProfessional,
      isIntegrated: false,
      isAmbiguous,
      reason: isProfessional
        ? 'GPU NVIDIA de ramo profissional/workstation.'
        : isModernAppSupported
          ? 'GPU NVIDIA compatível com NVIDIA App e drivers atuais.'
          : isLegacy
            ? 'GPU NVIDIA antiga fora da lista de suporte do NVIDIA App (somente driver compatível/legado).'
            : 'Modelo NVIDIA não identificado com certeza para automação.'
    };
  }

  // AMD
  const isProfessional = /\b(Radeon\s*PRO|FirePro|Instinct)\b/i.test(name);
  const isIntegrated =
    /\b(Radeon\s*\(TM\)\s*Graphics|Radeon\s*Graphics|Radeon\s*[6-8]\d{2}M|Vega\s*(3|6|7|8|9|10|11)\b)\b/i.test(name) &&
    !/\bRX\s*\d{3,4}\b/i.test(name);
  const isModernAdrenalin =
    /\b(RX\s*(5|6|7|8|9)\d{3}|Radeon\s*[6-8]\d{2}M|Radeon\s*\(TM\)\s*Graphics|Radeon\s*Graphics)\b/i.test(name);
  const isLegacy =
    !isModernAdrenalin &&
    /\b(RX\s*(4|5)\d{2}|Radeon\s*Vega\s*(56|64|Frontier)|R[579]\s*\d{3}|HD\s*\d{4}|Radeon\s*VII)\b/i.test(name);

  const isAmbiguous = !isProfessional && !isModernAdrenalin && !isLegacy;
  return {
    vendor: 'AMD',
    appSupported: isModernAdrenalin && !isProfessional,
    isLegacy,
    isProfessional,
    isIntegrated,
    isAmbiguous,
    reason: isProfessional
      ? 'GPU AMD de ramo profissional (Radeon PRO / FirePro).'
      : isModernAdrenalin
        ? 'GPU AMD compatível com AMD Software: Adrenalin Edition.'
        : isLegacy
          ? 'GPU AMD antiga fora do ramo atual do Adrenalin (somente driver legado/segurança compatível).'
          : 'Modelo AMD não identificado com certeza para automação.'
  };
}

export function detectOemRequirement(
  board: BoardInfo,
  pnpIds: PciHardwareIds,
  isHybridSystem: boolean
): { isOemSystem: boolean; oemManufacturer: string | null; requireOemPackage: boolean } {
  const mfr = board.systemManufacturer?.trim() ?? null;
  const mfrLower = mfr?.toLowerCase() ?? '';
  const isKnownOem = KNOWN_OEM_MANUFACTURERS.some((k) => mfrLower.includes(k));
  const isNotebook = board.chassis === 'notebook' || board.hasBattery;
  // Em notebooks OEM (especialmente híbridos) com SUBSYS específico de fabricante, priorizamos o pacote OEM
  const hasOemSubsys = Boolean(pnpIds.subsys && !/^00000000$/i.test(pnpIds.subsys));
  const requireOemPackage = isNotebook && isKnownOem && (isHybridSystem || hasOemSubsys);
  return {
    isOemSystem: isKnownOem,
    oemManufacturer: mfr,
    requireOemPackage
  };
}

export async function resolveGpuAdapterCompatibility(params: {
  gpu: GpuInfo;
  index: number;
  os: OsInfo;
  board: BoardInfo;
  allGpus: readonly GpuInfo[];
  softwareByVendor: { amd: GpuSoftwarePresence; nvidia: GpuSoftwarePresence };
  feedProvider: GpuDriverFeedProvider;
}): Promise<{
  report: GpuAdapterDriverReport;
  resolvedPackages: Map<string, OfficialPackageDescriptor>;
}> {
  const { gpu, index, os, board, allGpus, softwareByVendor, feedProvider } = params;
  const pnpIds = parsePciHardwareIds(gpu.pnpDeviceId);
  const gpuId = pnpIds.dev ? `${pnpIds.ven ?? 'UNK'}-${pnpIds.dev}-${index}` : `gpu-${index}`;
  const cls = classifyGpuSupport(gpu, pnpIds);
  const isHybridSystem = allGpus.length > 1;
  const oem = detectOemRequirement(board, pnpIds, isHybridSystem);

  const software: GpuSoftwarePresence =
    cls.vendor === 'AMD'
      ? softwareByVendor.amd
      : cls.vendor === 'NVIDIA'
        ? softwareByVendor.nvidia
        : { installed: false, name: null, version: null, executablePath: null };

  const installedDriverCommercial =
    cls.vendor === 'NVIDIA'
      ? normalizeNvidiaDriverVersion(gpu.driverVersion)
      : cls.vendor === 'AMD'
        ? normalizeAmdCommercialVersion(software.version)
        : null;

  const resolvedPackages = new Map<string, OfficialPackageDescriptor>();

  // Caso 1: Outro fabricante (Intel, Microsoft Basic Display, etc.)
  if (cls.vendor === 'OTHER') {
    return {
      report: {
        gpuId,
        name: gpu.name,
        vendor: gpu.vendor,
        pnpIds,
        isIntegrated: cls.isIntegrated,
        isDiscrete: !cls.isIntegrated,
        isProfessionalBranch: false,
        isOemSystem: oem.isOemSystem,
        oemManufacturer: oem.oemManufacturer,
        installedDriverVersion: gpu.driverVersion,
        installedDriverCommercial: null,
        installedDriverDate: gpu.driverDate,
        software,
        decision: 'unsupported-vendor',
        decisionHeadline: 'Instalação assistida indisponível para este fabricante',
        decisionDetail: cls.reason,
        versionComparison: 'unavailable',
        offers: [],
        officialSupportUrl: null
      },
      resolvedPackages
    };
  }

  const officialSupportUrl = cls.vendor === 'AMD' ? AMD_SUPPORT_URL : NVIDIA_DRIVERS_URL;

  // Verifica arquitetura 64-bit / Windows 10+
  const is64Bit = !os.architecture || /64/.test(os.architecture);
  if (!is64Bit) {
    return {
      report: {
        gpuId,
        name: gpu.name,
        vendor: gpu.vendor,
        pnpIds,
        isIntegrated: cls.isIntegrated,
        isDiscrete: !cls.isIntegrated,
        isProfessionalBranch: cls.isProfessional,
        isOemSystem: oem.isOemSystem,
        oemManufacturer: oem.oemManufacturer,
        installedDriverVersion: gpu.driverVersion,
        installedDriverCommercial,
        installedDriverDate: gpu.driverDate,
        software,
        decision: 'ambiguous',
        decisionHeadline: 'Compatibilidade não confirmada (arquitetura não 64-bit)',
        decisionDetail: 'Pacotes modernos AMD e NVIDIA exigem Windows 64-bit. Consulte a página oficial manualmente.',
        versionComparison: 'unavailable',
        offers: [buildManualOffer(`manual-${gpuId}`, cls.vendor, officialSupportUrl, 'Arquitetura de sistema não 64-bit.')],
        officialSupportUrl
      },
      resolvedPackages
    };
  }

  // Caso 2: Modelo ambíguo
  if (cls.isAmbiguous) {
    return {
      report: {
        gpuId,
        name: gpu.name,
        vendor: gpu.vendor,
        pnpIds,
        isIntegrated: cls.isIntegrated,
        isDiscrete: !cls.isIntegrated,
        isProfessionalBranch: false,
        isOemSystem: oem.isOemSystem,
        oemManufacturer: oem.oemManufacturer,
        installedDriverVersion: gpu.driverVersion,
        installedDriverCommercial,
        installedDriverDate: gpu.driverDate,
        software,
        decision: 'ambiguous',
        decisionHeadline: 'Compatibilidade não confirmada',
        decisionDetail: `${cls.reason} Consulte a página oficial do fabricante para evitar instalar um pacote incompatível.`,
        versionComparison: 'inconclusive',
        offers: [buildManualOffer(`manual-${gpuId}`, cls.vendor, officialSupportUrl, cls.reason)],
        officialSupportUrl
      },
      resolvedPackages
    };
  }

  // Caso 3: Pacote OEM (notebook/híbrido de marca) ou ramo profissional (Quadro/Radeon PRO)
  if (cls.isProfessional || oem.requireOemPackage) {
    const detail = cls.isProfessional
      ? `${cls.reason} Evite substituir um driver profissional/workstation por um pacote genérico.`
      : `Sistema portátil/híbrido OEM (${oem.oemManufacturer ?? 'fabricante do computador'}) detectado. O fabricante do equipamento pode exigir um pacote OEM validado para ambos os adaptadores de vídeo.`;
    const branch: GpuDriverBranch = cls.isProfessional ? 'professional' : 'oem';
    const feed = await feedProvider.lookup({
      vendor: cls.vendor,
      gpuName: gpu.name,
      pnpIds,
      appSupported: false,
      isLegacy: false,
      isProfessional: cls.isProfessional,
      isOem: oem.requireOemPackage,
      os
    });
    const offers: GpuDriverOffer[] = [];
    if (feed.driverPackage) {
      resolvedPackages.set(feed.driverPackage.offerId, feed.driverPackage);
      offers.push(toOffer(feed.driverPackage, 'install-driver-only'));
    } else {
      offers.push({
        offerId: `manual-oem-${gpuId}`,
        kind: 'open-official-page',
        title: cls.isProfessional
          ? `Consultar driver profissional oficial (${cls.vendor})`
          : `Consultar suporte oficial (${oem.oemManufacturer ?? cls.vendor})`,
        packageType: 'manual-page',
        branch,
        proposedVersion: null,
        releaseDate: null,
        sourceLabel: `${cls.vendor} / OEM Oficial`,
        officialPageUrl: feed.manualFallbackUrl || officialSupportUrl,
        hasDirectDownload: false,
        requiresElevation: false,
        notes: [detail],
        manualOnlyReason: detail
      });
    }

    return {
      report: {
        gpuId,
        name: gpu.name,
        vendor: gpu.vendor,
        pnpIds,
        isIntegrated: cls.isIntegrated,
        isDiscrete: !cls.isIntegrated,
        isProfessionalBranch: cls.isProfessional,
        isOemSystem: oem.isOemSystem,
        oemManufacturer: oem.oemManufacturer,
        installedDriverVersion: gpu.driverVersion,
        installedDriverCommercial,
        installedDriverDate: gpu.driverDate,
        software,
        decision: 'oem-or-pro-required',
        decisionHeadline: cls.isProfessional ? 'Ramo profissional exigido' : 'Pacote OEM recomendado',
        decisionDetail: detail,
        versionComparison: 'inconclusive',
        offers,
        officialSupportUrl
      },
      resolvedPackages
    };
  }

  // Consulta feed oficial (ou simulado nos testes)
  const feed = await feedProvider.lookup({
    vendor: cls.vendor,
    gpuName: gpu.name,
    pnpIds,
    appSupported: cls.appSupported,
    isLegacy: cls.isLegacy,
    isProfessional: false,
    isOem: false,
    os
  });

  const versionComparison = compareNormalizedVersions(
    installedDriverCommercial,
    feed.driverPackage?.version ?? null
  );

  const offers: GpuDriverOffer[] = [];
  let decision: GpuCompatibilityDecision;
  let decisionHeadline: string;
  let decisionDetail: string;

  // Caso 4: GPU antiga sem suporte ao aplicativo (AMD ou NVIDIA)
  if (cls.isLegacy) {
    if (versionComparison === 'up-to-date') {
      decision = 'up-to-date';
      decisionHeadline = 'Driver legado compatível já está atualizado';
      decisionDetail = `A versão instalada (${installedDriverCommercial ?? gpu.driverVersion}) já corresponde ao driver legado mais recente conhecido para esta GPU.`;
    } else {
      decision = 'legacy-driver-only';
      decisionHeadline = 'GPU antiga — oferecer somente o driver compatível';
      decisionDetail = `${cls.reason} O aplicativo moderno do fabricante não é suportado neste modelo.`;
      if (feed.driverPackage) {
        resolvedPackages.set(feed.driverPackage.offerId, feed.driverPackage);
        offers.push(toOffer(feed.driverPackage, 'install-driver-only'));
      } else {
        offers.push(
          buildManualOffer(
            `manual-legacy-${gpuId}`,
            cls.vendor,
            feed.manualFallbackUrl || officialSupportUrl,
            feed.sourceUnavailableReason ?? 'Consulte o ramo legado/segurança oficial na página do fabricante.'
          )
        );
      }
    }
  } else if (cls.vendor === 'AMD') {
    // Caso 5: AMD compatível com Adrenalin
    if (versionComparison === 'up-to-date') {
      decision = 'up-to-date';
      decisionHeadline = 'Driver atualizado';
      decisionDetail = software.installed
        ? `Driver e AMD Software: Adrenalin Edition (${software.version ?? 'instalado'}) estão atualizados.`
        : 'Driver compatível atualizado. O AMD Software: Adrenalin Edition não foi detectado.';
      if (!software.installed && feed.appPackage) {
        resolvedPackages.set(feed.appPackage.offerId, feed.appPackage);
        offers.push(toOffer(feed.appPackage, 'install-app'));
      } else if (!software.installed) {
        offers.push(
          buildManualOffer(
            `manual-amd-app-${gpuId}`,
            'AMD',
            AMD_SUPPORT_URL,
            'Baixe o AMD Software: Adrenalin Edition pelo suporte oficial da AMD.'
          )
        );
      }
    } else {
      decision = 'amd-adrenalin-supported';
      decisionHeadline = 'Compatível com AMD Software: Adrenalin Edition';
      decisionDetail =
        versionComparison === 'outdated'
          ? `Nova versão recomendada (${feed.driverPackage?.version}) disponível com driver + software juntos.`
          : 'GPU compatível com o ramo atual do AMD Software: Adrenalin Edition (driver + software).';
      if (feed.driverPackage) {
        resolvedPackages.set(feed.driverPackage.offerId, feed.driverPackage);
        offers.push(toOffer(feed.driverPackage, 'install-bundle'));
      } else {
        offers.push(
          buildManualOffer(
            `manual-amd-${gpuId}`,
            'AMD',
            AMD_SUPPORT_URL,
            feed.sourceUnavailableReason ?? 'Consulte o pacote Adrenalin Edition recomendado no suporte oficial da AMD.'
          )
        );
      }
    }
  } else {
    // Caso 6: NVIDIA compatível com NVIDIA App (app e driver verificados separadamente)
    if (versionComparison === 'up-to-date') {
      decision = 'up-to-date';
      decisionHeadline = 'Driver atualizado';
      decisionDetail = software.installed
        ? `Driver NVIDIA (${installedDriverCommercial}) atualizado e NVIDIA App instalado.`
        : `Driver NVIDIA (${installedDriverCommercial}) atualizado. O NVIDIA App é compatível e pode ser instalado separadamente.`;
    } else {
      decision = 'nvidia-app-supported';
      decisionHeadline = 'Compatível com NVIDIA App';
      decisionDetail =
        versionComparison === 'outdated'
          ? `Driver atual ${installedDriverCommercial ?? gpu.driverVersion ?? 'desconhecido'}; versão oficial ${feed.driverPackage?.version} disponível.`
          : 'GPU compatível com NVIDIA App. O aplicativo e o driver de vídeo são gerenciados separadamente.';
    }

    // Oferta do NVIDIA App (instalar se ausente, ou abrir se instalado)
    if (!software.installed) {
      if (feed.appPackage) {
        resolvedPackages.set(feed.appPackage.offerId, feed.appPackage);
        offers.push(
          toOffer(feed.appPackage, feed.appPackage.downloadUrl ? 'install-app' : 'open-official-page')
        );
      } else {
        offers.push({
          offerId: `manual-nvapp-${gpuId}`,
          kind: 'open-official-page',
          title: 'Obter NVIDIA App (página oficial)',
          packageType: 'software-only',
          branch: 'recommended',
          proposedVersion: null,
          releaseDate: null,
          sourceLabel: 'NVIDIA Oficial',
          officialPageUrl: NVIDIA_APP_URL,
          hasDirectDownload: false,
          requiresElevation: false,
          notes: ['Instale o NVIDIA App pelo canal oficial para gerenciar drivers Game Ready / Studio.'],
          manualOnlyReason: 'Download direto pela página oficial do NVIDIA App.'
        });
      }
    } else if (versionComparison !== 'up-to-date') {
      offers.push({
        offerId: `open-nvapp-${gpuId}`,
        kind: 'open-nvidia-app',
        title: 'Abrir NVIDIA App',
        packageType: 'software-only',
        branch: 'recommended',
        proposedVersion: feed.driverPackage?.version ?? null,
        releaseDate: feed.driverPackage?.releaseDate ?? null,
        sourceLabel: 'NVIDIA App instalado localmente',
        officialPageUrl: NVIDIA_APP_URL,
        hasDirectDownload: false,
        requiresElevation: false,
        notes: [
          'Atualize o driver Game Ready ou Studio dentro do NVIDIA App e clique em "Reverificar" no CoreShift para confirmar a nova versão.'
        ],
        manualOnlyReason: null
      });
    }

    // Oferta separada de driver NVIDIA quando houver atualização disponível
    if (versionComparison !== 'up-to-date') {
      if (feed.driverPackage) {
        resolvedPackages.set(feed.driverPackage.offerId, feed.driverPackage);
        offers.push(toOffer(feed.driverPackage, 'install-driver-only'));
      } else {
        offers.push(
          buildManualOffer(
            `manual-nv-driver-${gpuId}`,
            'NVIDIA',
            NVIDIA_DRIVERS_URL,
            feed.sourceUnavailableReason ?? 'Consulte a busca oficial de drivers NVIDIA.'
          )
        );
      }
    }
  }

  return {
    report: {
      gpuId,
      name: gpu.name,
      vendor: gpu.vendor,
      pnpIds,
      isIntegrated: cls.isIntegrated,
      isDiscrete: !cls.isIntegrated,
      isProfessionalBranch: false,
      isOemSystem: oem.isOemSystem,
      oemManufacturer: oem.oemManufacturer,
      installedDriverVersion: gpu.driverVersion,
      installedDriverCommercial,
      installedDriverDate: gpu.driverDate,
      software,
      decision,
      decisionHeadline,
      decisionDetail,
      versionComparison,
      offers,
      officialSupportUrl
    },
    resolvedPackages
  };
}

function toOffer(
  pkg: OfficialPackageDescriptor,
  kind: GpuDriverOffer['kind']
): GpuDriverOffer {
  return {
    offerId: pkg.offerId,
    kind: pkg.downloadUrl ? kind : 'open-official-page',
    title: pkg.title,
    packageType: pkg.packageType,
    branch: pkg.branch,
    proposedVersion: pkg.version,
    releaseDate: pkg.releaseDate,
    sourceLabel: pkg.sourceLabel,
    officialPageUrl: pkg.officialPageUrl,
    hasDirectDownload: Boolean(pkg.downloadUrl),
    requiresElevation: Boolean(pkg.downloadUrl),
    notes: pkg.notes ?? [],
    manualOnlyReason: pkg.downloadUrl ? null : pkg.manualOnlyReason ?? null
  };
}

function buildManualOffer(
  offerId: string,
  vendor: 'AMD' | 'NVIDIA',
  url: string,
  reason: string
): GpuDriverOffer {
  return {
    offerId,
    kind: 'open-official-page',
    title:
      vendor === 'AMD'
        ? 'Abrir página oficial de drivers AMD'
        : 'Abrir busca oficial de drivers NVIDIA',
    packageType: 'manual-page',
    branch: 'recommended',
    proposedVersion: null,
    releaseDate: null,
    sourceLabel: vendor === 'AMD' ? 'Suporte Oficial AMD' : 'Drivers Oficiais NVIDIA',
    officialPageUrl: url,
    hasDirectDownload: false,
    requiresElevation: false,
    notes: [reason],
    manualOnlyReason: reason
  };
}
