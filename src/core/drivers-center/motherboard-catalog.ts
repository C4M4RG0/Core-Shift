import type {
  ComputerPlatformIdentity,
  DriverDeviceStatus,
  DriverOffer,
  DriverSignatureTrustMode,
  IgnoredDriverVersionRecord,
  MotherboardComponentCategory,
  PnpDeviceRaw,
  ResolvedDriverDevice
} from '@shared/types/drivers-center';
import { compareVersions } from './peripherals-catalog';

export interface MotherboardComponentPackage {
  offerId: string;
  category: Exclude<MotherboardComponentCategory, 'storage'>;
  title: string;
  ven: string;
  devs: string[];
  /** Se preenchido, exige correspondência com SUBSYS (preserva personalizações OEM). */
  requiredSubsys?: string[];
  /** Se true, bloqueia oferta em notebooks/desktops OEM para preservar customizações OEM. */
  blockOnOemPlatform?: boolean;
  /** Se preenchido, exige revisão específica da placa-mãe. */
  requiredBoardRevision?: string;
  sourceLabel: string;
  sourceUrl: string;
  delivery: 'assisted-inf' | 'assisted-exe' | 'manual-link';
  downloadUrl: string | null;
  expectedPublisher: string | null;
  expectedSha256: string | null;
  /** Modo de confiança de assinatura aceito (padrão estrito: 'vendor'). */
  signatureTrustMode?: DriverSignatureTrustMode;
  installerArgs?: string[];
  proposedVersion: string;
  minWindowsBuild: number;
  supportedArch: Array<'x64' | 'arm64'>;
  requiresReboot: boolean;
}

/**
 * Catálogo explícito de componentes de placa-mãe com validação por VEN/DEV/SUBSYS,
 * plataforma (OEM vs placa-mãe avulsa), revisão e ramo de versão.
 *
 * Decisão v1.9.0 (Etapa 3): a entrega assistida `assisted-inf` está **sem ofertas ativas**
 * porque nenhuma fonte oficial verificada oferece link direto `.zip` estável e baixável sem
 * bloqueio WAF/HTTP 403 (Intel) ou formulário/CAPTCHA interativo (Realtek). O pipeline de
 * extração segura `.zip`, verificação `.cat` e confiança WHQL é mantido intacto e coberto por
 * testes; qualquer oferta `assisted-inf` futura exigirá fonte oficial direta estável,
 * `expectedSha256` fixado, `signatureTrustMode` explícito e versão conferida no INF.
 */
export const MOTHERBOARD_COMPONENT_CATALOG: readonly MotherboardComponentPackage[] = [
  // ==================== WI-FI (variantes na mesma placa-mãe) ====================
  {
    offerId: 'intel-wifi-ax210-ax211-inf',
    category: 'wifi',
    title: 'Intel Wireless Wi-Fi Driver (AX200 / AX210 / AX211)',
    ven: '8086',
    devs: ['2723', '2725', '51F0', '51F1', '7A70'],
    blockOnOemPlatform: true,
    sourceLabel: 'Intel (Oficial — Placa-mãe avulsa)',
    sourceUrl: 'https://www.intel.com/content/www/us/en/download/19351/intel-wireless-wi-fi-drivers-for-windows-10-and-windows-11.html',
    // Rebaixado para consulta manual em 2026-12-13: link direto downloadmirror.intel.com/834966 retornou HTTP 403 Forbidden.
    delivery: 'manual-link',
    downloadUrl: null,
    expectedPublisher: 'Intel Corporation',
    expectedSha256: null,
    signatureTrustMode: 'vendor-or-whql',
    proposedVersion: '23.80.0.7',
    minWindowsBuild: 19041,
    supportedArch: ['x64'],
    requiresReboot: false
  },
  {
    offerId: 'mediatek-wifi-mt7922-manual',
    category: 'wifi',
    title: 'MediaTek Wi-Fi 6E MT7921 / MT7922 (Suporte da Placa-mãe / Windows Update)',
    ven: '14C3',
    devs: ['7961', '0616', '0608'],
    sourceLabel: 'Suporte oficial da placa-mãe / Microsoft Update Catalog',
    sourceUrl: 'https://catalog.update.microsoft.com/',
    delivery: 'manual-link',
    downloadUrl: null,
    expectedPublisher: 'MediaTek Inc.',
    expectedSha256: null,
    proposedVersion: '3.4.0.1063',
    minWindowsBuild: 19041,
    supportedArch: ['x64'],
    requiresReboot: false
  },
  {
    offerId: 'realtek-wifi-8852be-manual',
    category: 'wifi',
    title: 'Realtek 8852BE / 8852CE Wireless LAN (Suporte da Placa-mãe / Windows Update)',
    ven: '10EC',
    devs: ['B852', 'C852'],
    sourceLabel: 'Suporte oficial da placa-mãe / Microsoft Update Catalog',
    sourceUrl: 'https://catalog.update.microsoft.com/',
    delivery: 'manual-link',
    downloadUrl: null,
    expectedPublisher: 'Realtek Semiconductor Corp.',
    expectedSha256: null,
    proposedVersion: '6001.15.154.0',
    minWindowsBuild: 19041,
    supportedArch: ['x64'],
    requiresReboot: false
  },
  {
    offerId: 'qualcomm-wifi-fastconnect-manual',
    category: 'wifi',
    title: 'Qualcomm FastConnect Wi-Fi (Suporte da Placa-mãe / OEM)',
    ven: '17CB',
    devs: ['1103', '1107'],
    sourceLabel: 'Suporte oficial da placa-mãe / Qualcomm',
    sourceUrl: 'https://www.qualcomm.com/',
    delivery: 'manual-link',
    downloadUrl: null,
    expectedPublisher: 'Qualcomm Technologies, Inc.',
    expectedSha256: null,
    proposedVersion: '3.0.0.1200',
    minWindowsBuild: 22000,
    supportedArch: ['x64', 'arm64'],
    requiresReboot: false
  },

  // ==================== ETHERNET ====================
  {
    offerId: 'realtek-ethernet-25g-1g-inf',
    category: 'ethernet',
    title: 'Realtek PCIe GbE / 2.5GbE Family Controller',
    ven: '10EC',
    devs: ['8168', '8125', '8126'],
    blockOnOemPlatform: true,
    sourceLabel: 'Realtek / Microsoft Update Catalog',
    sourceUrl: 'https://www.realtek.com/Download/List?cate_id=584',
    delivery: 'manual-link',
    downloadUrl: null,
    expectedPublisher: 'Realtek Semiconductor Corp.',
    expectedSha256: null,
    proposedVersion: '1125.21.903.2024',
    minWindowsBuild: 19041,
    supportedArch: ['x64'],
    requiresReboot: false
  },
  {
    offerId: 'intel-ethernet-i225-i226-inf',
    category: 'ethernet',
    title: 'Intel Ethernet Controller (I219-V / I225-V / I226-V)',
    ven: '8086',
    devs: ['15F3', '125C', '15BC', '0D4F'],
    blockOnOemPlatform: true,
    sourceLabel: 'Intel (Oficial — Placa-mãe avulsa)',
    sourceUrl: 'https://www.intel.com/content/www/us/en/download/15084/intel-ethernet-adapter-complete-driver-pack.html',
    // Rebaixado para consulta manual em 2026-12-13: link direto downloadmirror.intel.com/834967 retornou HTTP 403 Forbidden.
    delivery: 'manual-link',
    downloadUrl: null,
    expectedPublisher: 'Intel Corporation',
    expectedSha256: null,
    signatureTrustMode: 'vendor-or-whql',
    proposedVersion: '2.1.4.3',
    minWindowsBuild: 19041,
    supportedArch: ['x64'],
    requiresReboot: false
  },

  // ==================== BLUETOOTH ====================
  {
    offerId: 'intel-wireless-bluetooth-inf',
    category: 'bluetooth',
    title: 'Intel Wireless Bluetooth Driver',
    ven: '8087',
    devs: ['0026', '0032', '0033'],
    blockOnOemPlatform: true,
    sourceLabel: 'Intel (Oficial — Placa-mãe avulsa)',
    sourceUrl: 'https://www.intel.com/content/www/us/en/download/18649/intel-wireless-bluetooth-drivers-for-windows-10-and-windows-11.html',
    // Rebaixado para consulta manual em 2026-12-13: link direto downloadmirror.intel.com/834968 retornou HTTP 403 Forbidden.
    delivery: 'manual-link',
    downloadUrl: null,
    expectedPublisher: 'Intel Corporation',
    expectedSha256: null,
    signatureTrustMode: 'vendor-or-whql',
    proposedVersion: '23.80.0.3',
    minWindowsBuild: 19041,
    supportedArch: ['x64'],
    requiresReboot: false
  },

  // ==================== CHIPSET ====================
  {
    offerId: 'amd-chipset-official',
    category: 'chipset',
    title: 'AMD Chipset Software (AM4 / AM5)',
    ven: '1022',
    devs: ['1480', '14D8', '1630', '790B'],
    blockOnOemPlatform: true,
    sourceLabel: 'AMD (Oficial)',
    sourceUrl: 'https://www.amd.com/pt/support/download/drivers.html',
    delivery: 'manual-link',
    downloadUrl: null,
    expectedPublisher: 'Advanced Micro Devices, Inc.',
    expectedSha256: null,
    proposedVersion: '6.10.17.152',
    minWindowsBuild: 19041,
    supportedArch: ['x64'],
    requiresReboot: true
  },
  {
    offerId: 'intel-chipset-official',
    category: 'chipset',
    title: 'Intel Chipset Device Software',
    ven: '8086',
    devs: ['7AA3', '7A23', '43A3', 'A323'],
    blockOnOemPlatform: true,
    sourceLabel: 'Intel (Oficial)',
    sourceUrl: 'https://www.intel.com/content/www/us/en/download/19347/chipset-inf-utility.html',
    delivery: 'manual-link',
    downloadUrl: null,
    expectedPublisher: 'Intel Corporation',
    expectedSha256: null,
    proposedVersion: '10.1.19913.8607',
    minWindowsBuild: 19041,
    supportedArch: ['x64'],
    requiresReboot: true
  },

  // ==================== ÁUDIO ====================
  {
    offerId: 'realtek-audio-uwd-oem',
    category: 'audio',
    title: 'Realtek High Definition / USB Audio (Pacote da Placa-mãe / OEM)',
    ven: '10EC',
    devs: ['0897', '1220', '4080', '0256'],
    sourceLabel: 'Suporte oficial da placa-mãe / OEM (preserva personalizações de áudio)',
    sourceUrl: 'https://catalog.update.microsoft.com/',
    delivery: 'manual-link',
    downloadUrl: null,
    expectedPublisher: 'Realtek Semiconductor Corp.',
    expectedSha256: null,
    proposedVersion: '6.0.9700.1',
    minWindowsBuild: 19041,
    supportedArch: ['x64'],
    requiresReboot: true
  },

  // ==================== USB ====================
  {
    offerId: 'usb-xhci-windows-native',
    category: 'usb',
    title: 'Controlador Host USB xHCI (Driver oficial Microsoft / Chipset)',
    ven: '1022',
    devs: ['149C', '1639', '43EE'],
    sourceLabel: 'Windows Update / AMD Chipset',
    sourceUrl: 'https://www.amd.com/pt/support/download/drivers.html',
    delivery: 'manual-link',
    downloadUrl: null,
    expectedPublisher: 'Microsoft Windows',
    expectedSha256: null,
    proposedVersion: '10.0.22621.1',
    minWindowsBuild: 19041,
    supportedArch: ['x64'],
    requiresReboot: false
  }
];

function getPlatformSupportPortal(platform: ComputerPlatformIdentity): { label: string; url: string } {
  const mfr = (
    platform.platformType === 'oem-laptop' || platform.platformType === 'oem-desktop'
      ? platform.computerManufacturer ?? ''
      : platform.boardManufacturer ?? platform.computerManufacturer ?? ''
  ).toLowerCase();

  if (mfr.includes('dell')) return { label: 'Suporte Oficial Dell (modelo exato)', url: 'https://www.dell.com/support/home/' };
  if (mfr.includes('lenovo')) return { label: 'Suporte Oficial Lenovo (modelo exato)', url: 'https://pcsupport.lenovo.com/' };
  if (mfr.includes('hp') || mfr.includes('hewlett')) return { label: 'Suporte Oficial HP (modelo exato)', url: 'https://support.hp.com/' };
  if (mfr.includes('acer')) return { label: 'Suporte Oficial Acer (modelo exato)', url: 'https://www.acer.com/support' };
  if (mfr.includes('asus')) return { label: 'Suporte Oficial ASUS (placa-mãe/revisão)', url: 'https://www.asus.com/support/' };
  if (mfr.includes('gigabyte')) return { label: 'Suporte Oficial GIGABYTE (placa-mãe/revisão)', url: 'https://www.gigabyte.com/Support' };
  if (mfr.includes('msi') || mfr.includes('micro-star')) return { label: 'Suporte Oficial MSI (placa-mãe/revisão)', url: 'https://www.msi.com/support' };
  if (mfr.includes('asrock')) return { label: 'Suporte Oficial ASRock (placa-mãe/revisão)', url: 'https://www.asrock.com/support/' };
  return { label: 'Microsoft Update Catalog', url: 'https://catalog.update.microsoft.com/' };
}

function classifyMotherboardCategory(dev: PnpDeviceRaw): MotherboardComponentCategory | null {
  const name = dev.name.toLowerCase();
  const cls = (dev.deviceClass ?? '').toLowerCase();

  // Controladores de armazenamento (somente inventário — boot-critical)
  if (
    cls === 'scsiadapter' ||
    cls === 'hdc' ||
    /nvme|sata|ahci|raid|\bvmd\b|storage controller|controlador de armazenamento/i.test(name)
  ) {
    return 'storage';
  }

  if (cls === 'net') {
    if (/wi-?fi|wireless|wlan|802\.11|ax2\d\d|mt79\d\d|8852/i.test(name)) return 'wifi';
    if (/bluetooth|wan miniport|virtual|vpn|hyper-v|loopback|tap-|radmin/i.test(name)) return null;
    if (/ethernet|gbe|gigabit|lan|family controller|i219|i225|i226|8168|8125/i.test(name)) return 'ethernet';
    return null;
  }

  if (cls === 'bluetooth' && (dev.busType === 'USB' || dev.busType === 'PCI')) {
    if (/intel|realtek|mediatek|qualcomm|generic bluetooth|wireless bluetooth/i.test(name)) {
      return 'bluetooth';
    }
    return null;
  }

  if (cls === 'media' && /realtek|high definition audio|smart sound|amd audio|intel.*audio/i.test(name)) {
    return 'audio';
  }

  if (cls === 'usb' && /xhci|host controller|controlador host/i.test(name)) {
    return 'usb';
  }

  if (cls === 'system' && /smbus|chipset|lpc|amd.*gpio|amd.*psp|intel.*management engine/i.test(name)) {
    return 'chipset';
  }

  return null;
}

export function resolveMotherboardComponents(
  platform: ComputerPlatformIdentity,
  devices: readonly PnpDeviceRaw[],
  ignoredVersions: readonly IgnoredDriverVersionRecord[],
  catalog: readonly MotherboardComponentPackage[] = MOTHERBOARD_COMPONENT_CATALOG
): ResolvedDriverDevice[] {
  const result: ResolvedDriverDevice[] = [];
  const portal = getPlatformSupportPortal(platform);
  const isOem = platform.platformType === 'oem-laptop' || platform.platformType === 'oem-desktop';

  for (const dev of devices) {
    const category = classifyMotherboardCategory(dev);
    if (!category) continue;

    const hwSummary =
      dev.ven && dev.dev
        ? `PCI\\VEN_${dev.ven}&DEV_${dev.dev}${dev.subsys ? `&SUBSYS_${dev.subsys}` : ''}`
        : dev.vid && dev.pid
          ? `USB\\VID_${dev.vid}&PID_${dev.pid}`
          : dev.hardwareIds[0] ?? dev.instanceId;

    const deviceId = `mb-${category}-${dev.ven ?? dev.vid ?? 'gen'}-${dev.dev ?? dev.pid ?? dev.instanceId.slice(-8)}`
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, '');

    // Controladores de armazenamento: somente inventário!
    if (category === 'storage') {
      result.push({
        deviceId,
        instanceId: dev.instanceId,
        tab: 'motherboard',
        category: 'storage',
        brand: dev.driverProvider ?? dev.manufacturer,
        displayName: dev.name,
        hardwareIdSummary: hwSummary,
        busType: dev.busType,
        driverVersion: dev.driverVersion,
        driverProvider: dev.driverProvider,
        driverInfName: dev.driverInfName,
        problemCode: dev.problemCode,
        status: 'inventory-only',
        statusSummary:
          'Somente inventário: controladores SATA, RAID, VMD e NVMe envolvidos na inicialização do Windows são reservados para validação separada e nunca entram na fila automática.',
        requiresModelConfirmation: false,
        confirmedModelId: null,
        ambiguousModelOptions: [],
        offers: []
      });
      continue;
    }

    const idVendor = dev.ven ?? dev.vid;
    const idDevice = dev.dev ?? dev.pid;

    const matchedPkg =
      idVendor && idDevice
        ? catalog.find(
            (p) =>
              p.category === category &&
              p.ven.toUpperCase() === idVendor.toUpperCase() &&
              p.devs.some((d) => d.toUpperCase() === idDevice.toUpperCase())
          )
        : undefined;

    if (!matchedPkg) {
      const status: DriverDeviceStatus =
        dev.problemCode !== 0
          ? 'missing-driver'
          : dev.driverVersion
            ? 'inconclusive'
            : 'missing-driver';
      result.push({
        deviceId,
        instanceId: dev.instanceId,
        tab: 'motherboard',
        category,
        brand: dev.driverProvider ?? dev.manufacturer,
        displayName: dev.name,
        hardwareIdSummary: hwSummary,
        busType: dev.busType,
        driverVersion: dev.driverVersion,
        driverProvider: dev.driverProvider,
        driverInfName: dev.driverInfName,
        problemCode: dev.problemCode,
        status,
        statusSummary:
          dev.problemCode !== 0
            ? `Driver ausente ou com erro (código ${dev.problemCode}). Consulte o suporte oficial do fabricante.`
            : 'Compatibilidade inconclusiva no catálogo verificado. Consulte o suporte oficial da placa-mãe/OEM ou Windows Update.',
        requiresModelConfirmation: false,
        confirmedModelId: null,
        ambiguousModelOptions: [],
        offers: [
          {
            offerId: `manual-portal-${deviceId}`,
            kind: 'device-driver',
            delivery: 'manual-link',
            actionLabel: 'Consultar página oficial',
            title: `Suporte oficial para ${dev.name}`,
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
            compatibilityReason: `Componente ${hwSummary} sem pacote automatizado validado. Priorize ${portal.label}.`
          }
        ]
      });
      continue;
    }

    // Validação 1: Revisão da placa-mãe (se exigida pelo pacote)
    if (
      matchedPkg.requiredBoardRevision &&
      platform.boardRevision &&
      !platform.boardRevision.toLowerCase().includes(matchedPkg.requiredBoardRevision.toLowerCase())
    ) {
      result.push({
        deviceId,
        instanceId: dev.instanceId,
        tab: 'motherboard',
        category,
        brand: dev.driverProvider ?? dev.manufacturer,
        displayName: dev.name,
        hardwareIdSummary: hwSummary,
        busType: dev.busType,
        driverVersion: dev.driverVersion,
        driverProvider: dev.driverProvider,
        driverInfName: dev.driverInfName,
        problemCode: dev.problemCode,
        status: 'inconclusive',
        statusSummary: `Revisão da placa-mãe incompatível: detectada "${platform.boardRevision}", mas o pacote exige "${matchedPkg.requiredBoardRevision}". Instalação bloqueada por segurança.`,
        requiresModelConfirmation: false,
        confirmedModelId: null,
        ambiguousModelOptions: [],
        offers: [
          {
            offerId: `rev-mismatch-${matchedPkg.offerId}`,
            kind: 'device-driver',
            delivery: 'manual-link',
            actionLabel: 'Consultar página oficial',
            title: `${matchedPkg.title} (verificar revisão exata)`,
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
            compatibilityReason: `Revisão da placa-mãe (${platform.boardRevision}) não corresponde à revisão exigida (${matchedPkg.requiredBoardRevision}).`,
            requiredBoardRevision: matchedPkg.requiredBoardRevision
          }
        ]
      });
      continue;
    }

    // Validação 2: Notebook/Desktop OEM -> bloqueia pacote genérico e prioriza página OEM
    if (isOem && matchedPkg.blockOnOemPlatform) {
      result.push({
        deviceId,
        instanceId: dev.instanceId,
        tab: 'motherboard',
        category,
        brand: dev.driverProvider ?? dev.manufacturer,
        displayName: dev.name,
        hardwareIdSummary: hwSummary,
        busType: dev.busType,
        driverVersion: dev.driverVersion,
        driverProvider: dev.driverProvider,
        driverInfName: dev.driverInfName,
        problemCode: dev.problemCode,
        status: 'inconclusive',
        statusSummary: `Computador OEM (${platform.computerManufacturer ?? 'OEM'} ${platform.computerModel ?? ''}): pacote genérico bloqueado para preservar personalizações OEM. Use o suporte oficial do modelo exato.`,
        requiresModelConfirmation: false,
        confirmedModelId: null,
        ambiguousModelOptions: [],
        offers: [
          {
            offerId: `oem-portal-${matchedPkg.offerId}`,
            kind: 'device-driver',
            delivery: 'manual-link',
            actionLabel: 'Consultar página oficial',
            title: `${matchedPkg.title} — Página oficial OEM`,
            sourceLabel: portal.label,
            sourceUrl: portal.url,
            downloadUrl: null,
            expectedPublisher: null,
            expectedSha256: null,
            installerArgs: [],
            currentVersion: dev.driverVersion,
            proposedVersion: null,
            requiresAdmin: true,
            requiresReboot: matchedPkg.requiresReboot,
            isNetworkDisruptive: category === 'ethernet' || category === 'wifi' || category === 'bluetooth',
            selectable: false,
            ignored: false,
            compatibilityReason:
              'Sistema OEM detectado. Pacotes genéricos de chipset/rede/áudio podem sobrescrever personalizações de energia, térmicas ou áudio do fabricante.'
          }
        ]
      });
      continue;
    }

    // Validação 3: Arquitetura e build do Windows
    const archOk =
      platform.windowsArch !== 'unknown' &&
      platform.windowsArch !== 'x86' &&
      matchedPkg.supportedArch.includes(platform.windowsArch);
    const buildOk = platform.windowsBuild === 0 || platform.windowsBuild >= matchedPkg.minWindowsBuild;

    if (!archOk || !buildOk) {
      result.push({
        deviceId,
        instanceId: dev.instanceId,
        tab: 'motherboard',
        category,
        brand: dev.driverProvider ?? dev.manufacturer,
        displayName: dev.name,
        hardwareIdSummary: hwSummary,
        busType: dev.busType,
        driverVersion: dev.driverVersion,
        driverProvider: dev.driverProvider,
        driverInfName: dev.driverInfName,
        problemCode: dev.problemCode,
        status: 'inconclusive',
        statusSummary: `Ambiente Windows (${platform.windowsArch}, build ${platform.windowsBuild}) fora dos requisitos do pacote (${matchedPkg.supportedArch.join('/')}, build >= ${matchedPkg.minWindowsBuild}).`,
        requiresModelConfirmation: false,
        confirmedModelId: null,
        ambiguousModelOptions: [],
        offers: []
      });
      continue;
    }

    // Comparação de versão no mesmo ramo
    const cmp = compareVersions(dev.driverVersion, matchedPkg.proposedVersion);
    const ignored = ignoredVersions.some(
      (i) =>
        i.deviceInstanceId.toLowerCase() === dev.instanceId.toLowerCase() &&
        i.offerId === matchedPkg.offerId &&
        i.version === matchedPkg.proposedVersion
    );

    const needsInstall = dev.problemCode !== 0 || !dev.driverVersion;
    const isUpdateAvailable = !ignored && (needsInstall || (cmp !== null && cmp < 0));
    const isUpToDate = !needsInstall && cmp !== null && cmp >= 0;

    const selectable =
      !ignored &&
      isUpdateAvailable &&
      (matchedPkg.delivery === 'assisted-inf' || matchedPkg.delivery === 'assisted-exe') &&
      Boolean(matchedPkg.downloadUrl && matchedPkg.expectedPublisher);

    const actionLabel: DriverOffer['actionLabel'] = isUpToDate
      ? 'Atualizado'
      : selectable
        ? needsInstall
          ? 'Instalar'
          : 'Atualizar'
        : 'Consultar página oficial';

    const status: DriverDeviceStatus = needsInstall
      ? 'missing-driver'
      : isUpdateAvailable
        ? 'update-available'
        : isUpToDate
          ? 'up-to-date'
          : 'inconclusive';

    const offer: DriverOffer = {
      offerId: matchedPkg.offerId,
      kind: 'device-driver',
      delivery: selectable ? matchedPkg.delivery : 'manual-link',
      actionLabel,
      title: matchedPkg.title,
      sourceLabel: matchedPkg.sourceLabel,
      sourceUrl: matchedPkg.sourceUrl,
      downloadUrl: matchedPkg.downloadUrl,
      expectedPublisher: matchedPkg.expectedPublisher,
      expectedSha256: matchedPkg.expectedSha256,
      installerArgs: matchedPkg.installerArgs ?? [],
      currentVersion: dev.driverVersion,
      proposedVersion: matchedPkg.proposedVersion,
      requiresAdmin: true,
      requiresReboot: matchedPkg.requiresReboot,
      isNetworkDisruptive: category === 'ethernet' || category === 'wifi' || category === 'bluetooth',
      selectable,
      ignored,
      compatibilityReason: `Componente real ${hwSummary} validado para placa ${platform.boardManufacturer ?? ''} ${platform.boardProduct ?? ''}${platform.boardRevision ? ` (${platform.boardRevision})` : ''}, Windows ${platform.windowsArch} (build ${platform.windowsBuild}).${category === 'ethernet' || category === 'wifi' || category === 'bluetooth' ? ' Atenção: atualizações de rede podem causar perda temporária de conexão.' : ''}`,
      supportedArch: matchedPkg.supportedArch,
      minWindowsBuild: matchedPkg.minWindowsBuild
    };

    result.push({
      deviceId,
      instanceId: dev.instanceId,
      tab: 'motherboard',
      category,
      brand: dev.driverProvider ?? dev.manufacturer,
      displayName: dev.name,
      hardwareIdSummary: hwSummary,
      busType: dev.busType,
      driverVersion: dev.driverVersion,
      driverProvider: dev.driverProvider,
      driverInfName: dev.driverInfName,
      problemCode: dev.problemCode,
      status,
      statusSummary: ignored
        ? `Versão ${matchedPkg.proposedVersion} ignorada pelo usuário.`
        : status === 'update-available'
          ? `Atualização disponível: ${dev.driverVersion ?? 'Sem driver'} → ${matchedPkg.proposedVersion}.`
          : status === 'up-to-date'
            ? `Driver atualizado (${dev.driverVersion}).`
            : status === 'missing-driver'
              ? `Driver ausente ou com problema (código ${dev.problemCode}).`
              : 'Compatibilidade inconclusiva; consulte a fonte oficial.',
      requiresModelConfirmation: false,
      confirmedModelId: null,
      ambiguousModelOptions: [],
      offers: [offer]
    });
  }

  return result;
}
