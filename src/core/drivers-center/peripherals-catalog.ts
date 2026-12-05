import type {
  AmbiguousModelOption,
  CompanionAppPresence,
  DriverOffer,
  IgnoredDriverVersionRecord,
  PeripheralBrand,
  PnpDeviceRaw,
  ResolvedDriverDevice
} from '@shared/types/drivers-center';

export interface PeripheralModelDefinition {
  modelId: string;
  brand: PeripheralBrand;
  modelName: string;
  vid: string;
  /** VIDs alternativos usados pelo mesmo modelo em diferentes lotes/modos (ex.: cabo vs 2.4G vs BT). */
  extraVids?: string[];
  pids: string[];
  /** Padrões exatos de nome reportado pelo firmware (útil para Bluetooth LE ou dongles multi-VID). */
  namePatterns?: readonly RegExp[];
  /** Se true, o VID/PID pertence a um receptor compartilhado que admite vários modelos. */
  isSharedReceiver?: boolean;
  sharedReceiverOptions?: AmbiguousModelOption[];
  hardwareRevisionHint?: string | null;
  companionApp?: {
    appId: string;
    title: string;
    sourceLabel: string;
    sourceUrl: string;
    /** Presente apenas quando há instalador oficial com publicador e metadados verificáveis. */
    downloadUrl: string | null;
    expectedPublisher: string | null;
    expectedSha256: string | null;
    latestVersion: string | null;
    installerArgs?: string[];
  };
  webConfigurator?: {
    title: string;
    url: string;
  };
  firmwarePage?: {
    title: string;
    url: string;
  };
}

const LOGITECH_GHUB_APP: NonNullable<PeripheralModelDefinition['companionApp']> = {
  appId: 'logitech-ghub',
  title: 'Logitech G HUB',
  sourceLabel: 'Logitech G (Oficial)',
  sourceUrl: 'https://www.logitechg.com/pt-br/innovation/g-hub.html',
  downloadUrl: 'https://download01.logi.com/web/ftp/pub/techsupport/gaming/lghub_installer.exe',
  expectedPublisher: 'Logitech',
  expectedSha256: null,
  latestVersion: '2025.1.0',
  installerArgs: []
};

const LOGITECH_FIRMWARE: NonNullable<PeripheralModelDefinition['firmwarePage']> = {
  title: 'Firmware oficial via Logitech G HUB / Suporte Logitech',
  url: 'https://support.logi.com/'
};

/**
 * Catálogo explícito de periféricos com correspondência verificável por VID/PID
 * e nome oficial reportado pelo firmware em conexões Bluetooth/2.4 GHz.
 */
export const PERIPHERALS_CATALOG: readonly PeripheralModelDefinition[] = [
  // ==================== LOGITECH G (VID 046D) ====================
  {
    modelId: 'logitech-g603',
    brand: 'Logitech',
    modelName: 'Logitech G603 LIGHTSPEED',
    vid: '046D',
    pids: ['C539', '406C', 'B01C'],
    namePatterns: [/\bg603\b/i],
    companionApp: LOGITECH_GHUB_APP,
    firmwarePage: LOGITECH_FIRMWARE
  },
  {
    modelId: 'logitech-g403-hero',
    brand: 'Logitech',
    modelName: 'Logitech G403 HERO',
    vid: '046D',
    pids: ['C08F'],
    namePatterns: [/\bg403\s*hero\b/i],
    companionApp: LOGITECH_GHUB_APP,
    firmwarePage: LOGITECH_FIRMWARE
  },
  {
    modelId: 'logitech-g403-prodigy',
    brand: 'Logitech',
    modelName: 'Logitech G403 Prodigy',
    vid: '046D',
    pids: ['C083', 'C082'],
    namePatterns: [/\bg403\b/i],
    companionApp: LOGITECH_GHUB_APP,
    firmwarePage: LOGITECH_FIRMWARE
  },
  {
    modelId: 'logitech-g-pro-x-superlight',
    brand: 'Logitech',
    modelName: 'Logitech G PRO X SUPERLIGHT',
    vid: '046D',
    pids: ['C094', 'C09B'],
    namePatterns: [/pro\s*x\s*superlight/i],
    companionApp: LOGITECH_GHUB_APP,
    firmwarePage: LOGITECH_FIRMWARE
  },
  {
    modelId: 'logitech-g-pro-wireless',
    brand: 'Logitech',
    modelName: 'Logitech G PRO Wireless',
    vid: '046D',
    pids: ['C088'],
    namePatterns: [/\bg\s*pro\s*wireless\b/i],
    companionApp: LOGITECH_GHUB_APP,
    firmwarePage: LOGITECH_FIRMWARE
  },
  {
    modelId: 'logitech-g502-hero',
    brand: 'Logitech',
    modelName: 'Logitech G502 HERO / G502 X',
    vid: '046D',
    pids: ['C08B', 'C099'],
    namePatterns: [/\bg502\b/i],
    companionApp: LOGITECH_GHUB_APP,
    firmwarePage: LOGITECH_FIRMWARE
  },
  {
    modelId: 'logitech-g305',
    brand: 'Logitech',
    modelName: 'Logitech G305 LIGHTSPEED',
    vid: '046D',
    pids: ['C53F', '4074'],
    namePatterns: [/\bg305\b|\bg304\b/i],
    companionApp: LOGITECH_GHUB_APP,
    firmwarePage: LOGITECH_FIRMWARE
  },
  {
    modelId: 'logitech-g203-g102',
    brand: 'Logitech',
    modelName: 'Logitech G203 / G102 LIGHTSYNC',
    vid: '046D',
    pids: ['C092', 'C084'],
    namePatterns: [/\bg203\b|\bg102\b/i],
    companionApp: LOGITECH_GHUB_APP,
    firmwarePage: LOGITECH_FIRMWARE
  },
  {
    modelId: 'logitech-g703',
    brand: 'Logitech',
    modelName: 'Logitech G703 LIGHTSPEED',
    vid: '046D',
    pids: ['C087', 'C090'],
    namePatterns: [/\bg703\b/i],
    companionApp: LOGITECH_GHUB_APP,
    firmwarePage: LOGITECH_FIRMWARE
  },
  {
    modelId: 'logitech-g903',
    brand: 'Logitech',
    modelName: 'Logitech G903 LIGHTSPEED',
    vid: '046D',
    pids: ['C086', 'C091'],
    namePatterns: [/\bg903\b/i],
    companionApp: LOGITECH_GHUB_APP,
    firmwarePage: LOGITECH_FIRMWARE
  },
  {
    modelId: 'logitech-g-keyboard',
    brand: 'Logitech',
    modelName: 'Teclado Logitech G (PRO / G213 / G512 / G513 / G915)',
    vid: '046D',
    pids: ['C339', 'C33C', 'C336', 'C33E', 'C33F'],
    namePatterns: [/\b(g213|g512|g513|g915|g\s*pro\s*keyboard)\b/i],
    companionApp: LOGITECH_GHUB_APP,
    firmwarePage: LOGITECH_FIRMWARE
  },

  // ==================== LOGITECH PRODUTIVIDADE (OPTIONS+) ====================
  {
    modelId: 'logitech-mx-master-3s',
    brand: 'Logitech',
    modelName: 'Logitech MX Master 3S',
    vid: '046D',
    pids: ['B034'],
    namePatterns: [/mx\s*master\s*3s/i],
    companionApp: {
      appId: 'logi-options-plus',
      title: 'Logi Options+',
      sourceLabel: 'Logitech (Oficial)',
      sourceUrl: 'https://www.logitech.com/pt-br/software/logi-options-plus.html',
      downloadUrl: 'https://download01.logi.com/web/ftp/pub/techsupport/optionsplus/logioptionsplus_installer.exe',
      expectedPublisher: 'Logitech',
      expectedSha256: null,
      latestVersion: '1.86.0',
      installerArgs: []
    },
    firmwarePage: {
      title: 'Ferramenta de atualização de firmware Logitech',
      url: 'https://support.logi.com/'
    }
  },
  {
    modelId: 'logitech-shared-receiver',
    brand: 'Logitech',
    modelName: 'Receptor Logitech Compartilhado (Unifying / Bolt / Lightspeed)',
    vid: '046D',
    pids: ['C52B', 'C548', 'C547'],
    isSharedReceiver: true,
    sharedReceiverOptions: [
      { modelId: 'logitech-g603', label: 'Logitech G603 LIGHTSPEED (G HUB)' },
      { modelId: 'logitech-g403-hero', label: 'Logitech G403 HERO / Prodigy (G HUB)' },
      { modelId: 'logitech-g-pro-x-superlight', label: 'Logitech G PRO X SUPERLIGHT (G HUB)' },
      { modelId: 'logitech-g502-hero', label: 'Logitech G502 HERO / X (G HUB)' },
      { modelId: 'logitech-g305', label: 'Logitech G305 LIGHTSPEED (G HUB)' },
      { modelId: 'logitech-g703', label: 'Logitech G703 LIGHTSPEED (G HUB)' },
      { modelId: 'logitech-g903', label: 'Logitech G903 LIGHTSPEED (G HUB)' },
      { modelId: 'logitech-mx-master-3s', label: 'Logitech MX Master 3S / Linha MX (Logi Options+)' }
    ]
  },

  // ==================== RAZER (VID 1532) ====================
  {
    modelId: 'razer-deathadder-v3-pro',
    brand: 'Razer',
    modelName: 'Razer DeathAdder V3 Pro',
    vid: '1532',
    pids: ['00B6', '00B7'],
    namePatterns: [/deathadder\s*v3\s*pro/i],
    companionApp: {
      appId: 'razer-synapse-4',
      title: 'Razer Synapse 4',
      sourceLabel: 'Razer (Oficial)',
      sourceUrl: 'https://www.razer.com/synapse-4',
      downloadUrl: null,
      expectedPublisher: 'Razer USA Ltd.',
      expectedSha256: null,
      latestVersion: '4.0.0'
    },
    firmwarePage: {
      title: 'Guia oficial de Firmware Razer',
      url: 'https://mysupport.razer.com/'
    }
  },
  {
    modelId: 'razer-viper-v2-pro',
    brand: 'Razer',
    modelName: 'Razer Viper V2 Pro',
    vid: '1532',
    pids: ['00A5', '00A6'],
    namePatterns: [/viper\s*v2\s*pro/i],
    companionApp: {
      appId: 'razer-synapse-4',
      title: 'Razer Synapse 4',
      sourceLabel: 'Razer (Oficial)',
      sourceUrl: 'https://www.razer.com/synapse-4',
      downloadUrl: null,
      expectedPublisher: 'Razer USA Ltd.',
      expectedSha256: null,
      latestVersion: '4.0.0'
    },
    firmwarePage: {
      title: 'Guia oficial de Firmware Razer',
      url: 'https://mysupport.razer.com/'
    }
  },
  {
    modelId: 'razer-huntsman-mini',
    brand: 'Razer',
    modelName: 'Razer Huntsman Mini',
    vid: '1532',
    pids: ['0257'],
    namePatterns: [/huntsman\s*mini/i],
    companionApp: {
      appId: 'razer-synapse-3',
      title: 'Razer Synapse 3',
      sourceLabel: 'Razer (Oficial)',
      sourceUrl: 'https://www.razer.com/synapse-3',
      downloadUrl: null,
      expectedPublisher: 'Razer USA Ltd.',
      expectedSha256: null,
      latestVersion: '3.9.0'
    },
    firmwarePage: {
      title: 'Guia oficial de Firmware Razer',
      url: 'https://mysupport.razer.com/'
    }
  },

  // ==================== AKKO (VID 3151) ====================
  {
    modelId: 'akko-5075b-plus',
    brand: 'AKKO',
    modelName: 'AKKO 5075B Plus',
    vid: '3151',
    pids: ['4015'],
    namePatterns: [/\bakko[\s_-]*5075b/i],
    hardwareRevisionHint: 'Beken / 5075B Plus',
    companionApp: {
      appId: 'akko-cloud',
      title: 'AKKO Cloud Driver',
      sourceLabel: 'AKKO Gear (Oficial)',
      sourceUrl: 'https://en.akkogear.com/download/',
      downloadUrl: null,
      expectedPublisher: null,
      expectedSha256: null,
      latestVersion: null
    },
    webConfigurator: {
      title: 'AKKO Web Configurator (WebHID)',
      url: 'https://web.akkogear.com/'
    },
    firmwarePage: {
      title: 'Instruções oficiais de firmware AKKO',
      url: 'https://en.akkogear.com/download/'
    }
  },
  {
    modelId: 'akko-shared-dongle',
    brand: 'AKKO',
    modelName: 'Receptor 2.4 GHz AKKO (Compartilhado)',
    vid: '3151',
    pids: ['4010'],
    isSharedReceiver: true,
    sharedReceiverOptions: [
      { modelId: 'akko-5075b-plus', label: 'AKKO 5075B Plus (AKKO Cloud / Web Configurator)' }
    ]
  },

  // ==================== AULA (VID 258A / 3554 / 0C45 + Bluetooth) ====================
  {
    modelId: 'aula-f75',
    brand: 'AULA',
    modelName: 'AULA F75',
    vid: '258A',
    extraVids: ['3554', '0C45'],
    pids: ['010C', '002A', '0016', '1007', 'FA09', 'F58E', 'F58F', '7698'],
    namePatterns: [/\baula[\s_-]*f75\b/i, /\bf75[\s_-]*(2\.4g|bt|5\.0|3\.0|tri-?mode)\b/i],
    hardwareRevisionHint: 'F75 Tri-Mode (USB / 2.4 GHz / Bluetooth)',
    companionApp: {
      appId: 'aula-driver',
      title: 'AULA F75 Software Oficial',
      sourceLabel: 'AULA (Oficial)',
      sourceUrl: 'https://www.aulastar.com/driver/',
      downloadUrl: null,
      expectedPublisher: null,
      expectedSha256: null,
      latestVersion: null
    },
    firmwarePage: {
      title: 'Página oficial de downloads e firmware AULA',
      url: 'https://www.aulastar.com/driver/'
    }
  },
  {
    modelId: 'aula-shared-controller',
    brand: 'AULA',
    modelName: 'Teclado / Receptor com controlador compartilhado (VID 258A)',
    vid: '258A',
    pids: ['0049'],
    isSharedReceiver: true,
    sharedReceiverOptions: [
      { modelId: 'aula-f75', label: 'AULA F75 (Software oficial AULA)' }
    ]
  },

  // ==================== ATTACK SHARK (VID 1D57 / 3554) ====================
  {
    modelId: 'attack-shark-x3',
    brand: 'Attack Shark',
    modelName: 'Attack Shark X3',
    vid: '1D57',
    extraVids: ['3554'],
    pids: ['FA60'],
    namePatterns: [/attack\s*shark[\s_-]*x3/i],
    hardwareRevisionHint: 'X3 PAW3395',
    companionApp: {
      appId: 'attack-shark-driver',
      title: 'Attack Shark X3 Software',
      sourceLabel: 'Attack Shark (Oficial)',
      sourceUrl: 'https://attackshark.com/pages/driver-download',
      downloadUrl: null,
      expectedPublisher: null,
      expectedSha256: null,
      latestVersion: null
    },
    webConfigurator: {
      title: 'Attack Shark Web Driver (quando suportado pelo lote)',
      url: 'https://attackshark.com/pages/driver-download'
    },
    firmwarePage: {
      title: 'Página oficial de firmware Attack Shark',
      url: 'https://attackshark.com/pages/driver-download'
    }
  },

  // ==================== REDRAGON (VID 0C45 / 258A) ====================
  {
    modelId: 'redragon-kumara-k552',
    brand: 'Redragon',
    modelName: 'Redragon Kumara K552',
    vid: '0C45',
    pids: ['5004'],
    namePatterns: [/redragon.*k552|kumara\s*k552/i],
    hardwareRevisionHint: 'K552 RGB / Rainbow',
    companionApp: {
      appId: 'redragon-software',
      title: 'Redragon K552 Software Oficial',
      sourceLabel: 'Redragon (Oficial)',
      sourceUrl: 'https://www.redragonzone.com/pages/download',
      downloadUrl: null,
      expectedPublisher: null,
      expectedSha256: null,
      latestVersion: null
    },
    firmwarePage: {
      title: 'Downloads e firmware oficial Redragon',
      url: 'https://www.redragonzone.com/pages/download'
    }
  },
  {
    modelId: 'redragon-cobra-m711',
    brand: 'Redragon',
    modelName: 'Redragon Cobra M711',
    vid: '0C45',
    pids: ['652F'],
    namePatterns: [/redragon.*m711|cobra\s*m711/i],
    companionApp: {
      appId: 'redragon-software',
      title: 'Redragon M711 Software Oficial',
      sourceLabel: 'Redragon (Oficial)',
      sourceUrl: 'https://www.redragonzone.com/pages/download',
      downloadUrl: null,
      expectedPublisher: null,
      expectedSha256: null,
      latestVersion: null
    }
  }
];

export const PERIPHERALS_BY_MODEL_ID = new Map(
  PERIPHERALS_CATALOG.map((m) => [m.modelId, m])
);

export const KNOWN_PERIPHERAL_VIDS: Record<string, PeripheralBrand> = {
  '046D': 'Logitech',
  '1532': 'Razer',
  '3151': 'AKKO',
  '258A': 'AULA',
  '3554': 'AULA',
  '1D57': 'Attack Shark',
  '0C45': 'Redragon'
};

export function compareVersions(a: string | null, b: string | null): number | null {
  if (!a || !b) return null;
  const pa = a.split(/[^0-9]+/).filter(Boolean).map(Number);
  const pb = b.split(/[^0-9]+/).filter(Boolean).map(Number);
  if (pa.length === 0 || pb.length === 0) return null;
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const va = pa[i] ?? 0;
    const vb = pb[i] ?? 0;
    if (va !== vb) return va > vb ? 1 : -1;
  }
  return 0;
}

function isIgnored(
  ignored: readonly IgnoredDriverVersionRecord[],
  instanceId: string,
  offerId: string,
  version: string | null
): boolean {
  const targetVer = version ?? 'manual';
  return ignored.some(
    (i) =>
      i.deviceInstanceId.toLowerCase() === instanceId.toLowerCase() &&
      i.offerId === offerId &&
      i.version === targetVer
  );
}

function isGenericHidName(name: string): boolean {
  return /^(dispositivo de entrada usb|usb input device|dispositivo hid|hid-compliant|teclado hid|hid keyboard|mouse compat[ií]vel com hid|usb composite device|dispositivo composto usb)/i.test(
    name.trim()
  );
}

function findCatalogModel(dev: PnpDeviceRaw): { model: PeripheralModelDefinition; matchSource: 'vid-pid' | 'firmware-name' } | null {
  // 1. Correspondência prioritária por nome explícito de modelo reportado pelo firmware (ex.: AULA-F75 em Bluetooth ou 2.4G)
  for (const m of PERIPHERALS_CATALOG) {
    if (m.isSharedReceiver) continue;
    if (m.namePatterns?.some((rx) => rx.test(dev.name))) {
      // Se o dispositivo tem VID conhecido de outra marca incompatível, não força correspondência
      if (dev.vid) {
        const allowedVids = [m.vid, ...(m.extraVids ?? [])];
        if (!allowedVids.includes(dev.vid) && KNOWN_PERIPHERAL_VIDS[dev.vid] && KNOWN_PERIPHERAL_VIDS[dev.vid] !== m.brand) {
          continue;
        }
      }
      return { model: m, matchSource: 'firmware-name' };
    }
  }

  // 2. Correspondência exata por VID + PID
  if (dev.vid && dev.pid) {
    for (const m of PERIPHERALS_CATALOG) {
      const allowedVids = [m.vid, ...(m.extraVids ?? [])];
      if (allowedVids.includes(dev.vid) && m.pids.includes(dev.pid)) {
        return { model: m, matchSource: 'vid-pid' };
      }
    }
  }

  return null;
}

/**
 * Resolve periféricos detectados no PnP para ofertas explícitas e auditáveis.
 * Agrupa múltiplas interfaces compostas (MI_00, MI_01...) do mesmo periférico físico,
 * priorizando o registro com nome mais informativo (não genérico).
 */
export function resolvePeripherals(
  devices: readonly PnpDeviceRaw[],
  companionApps: readonly CompanionAppPresence[],
  confirmedModels: ReadonlyMap<string, string>,
  ignoredVersions: readonly IgnoredDriverVersionRecord[]
): ResolvedDriverDevice[] {
  const appById = new Map(companionApps.map((a) => [a.appId, a]));

  // Ordena para que registros com nome específico do fabricante/modelo sejam processados antes de interfaces HID genéricas
  const sortedDevices = [...devices].sort((a, b) => {
    const aGen = isGenericHidName(a.name) ? 1 : 0;
    const bGen = isGenericHidName(b.name) ? 1 : 0;
    return aGen - bGen;
  });

  const result: ResolvedDriverDevice[] = [];
  const seenKeys = new Set<string>();

  for (const dev of sortedDevices) {
    const nameMatch = findCatalogModel(dev);

    const isPeripheralClass =
      dev.deviceClass === 'HIDClass' ||
      dev.deviceClass === 'Keyboard' ||
      dev.deviceClass === 'Mouse' ||
      (dev.busType === 'USB' && Boolean(dev.vid && KNOWN_PERIPHERAL_VIDS[dev.vid])) ||
      (dev.isBluetooth && (Boolean(dev.vid && KNOWN_PERIPHERAL_VIDS[dev.vid]) || Boolean(nameMatch)));

    if (!isPeripheralClass) continue;
    if (!dev.vid && !nameMatch) continue;

    // Deduplica interfaces compostas do mesmo periférico físico
    const dedupKey = dev.vid && dev.pid
      ? `${dev.vid}:${dev.pid}:${dev.isBluetooth ? 'BT' : 'USB'}`
      : nameMatch
        ? `model:${nameMatch.model.modelId}:${dev.isBluetooth ? 'BT' : 'USB'}`
        : `inst:${dev.instanceId.toUpperCase()}`;

    if (seenKeys.has(dedupKey)) continue;
    seenKeys.add(dedupKey);

    const deviceId = (
      dev.vid && dev.pid
        ? `periph-${dev.vid}-${dev.pid}-${dev.isBluetooth ? 'bt' : 'usb'}`
        : `periph-${nameMatch?.model.modelId ?? dev.instanceId.slice(-10)}`
    )
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, '');

    const hwSummary =
      dev.vid && dev.pid
        ? `VID_${dev.vid}&PID_${dev.pid}${dev.usbInterface ? `&MI_${dev.usbInterface}` : ''}${dev.isBluetooth ? ' (Bluetooth)' : ''}`
        : `${dev.isBluetooth ? 'Bluetooth' : dev.busType} — "${dev.name}"`;

    const confirmedModelId = confirmedModels.get(dev.instanceId) ?? null;
    const effectiveModel =
      confirmedModelId && PERIPHERALS_BY_MODEL_ID.has(confirmedModelId)
        ? PERIPHERALS_BY_MODEL_ID.get(confirmedModelId)!
        : nameMatch?.model ?? null;

    // Caso 1: Receptor compartilhado / ID ambíguo ainda não confirmado pelo usuário
    if (effectiveModel?.isSharedReceiver && !confirmedModelId) {
      result.push({
        deviceId,
        instanceId: dev.instanceId,
        tab: 'peripherals',
        category: 'peripheral',
        brand: effectiveModel.brand,
        displayName: effectiveModel.modelName,
        hardwareIdSummary: hwSummary,
        busType: dev.busType,
        driverVersion: dev.driverVersion,
        driverProvider: dev.driverProvider,
        driverInfName: dev.driverInfName,
        problemCode: dev.problemCode,
        status: 'model-unconfirmed',
        statusSummary:
          'Modelo não confirmado: este receptor/ID compartilhado admite vários modelos. Confirme o modelo exato antes de receber ofertas de software.',
        requiresModelConfirmation: true,
        confirmedModelId: null,
        ambiguousModelOptions: effectiveModel.sharedReceiverOptions ?? [],
        offers: []
      });
      continue;
    }

    // Caso 2: Dispositivo HID funcional genérico fora do catálogo de marcas cobertas
    if (!effectiveModel) {
      const knownBrand = dev.vid ? KNOWN_PERIPHERAL_VIDS[dev.vid] ?? null : null;
      const isHidWorking = dev.problemCode === 0 && Boolean(dev.driverVersion || dev.driverProvider);
      if (!knownBrand && !isHidWorking && dev.problemCode === 0) continue;

      result.push({
        deviceId,
        instanceId: dev.instanceId,
        tab: 'peripherals',
        category: 'peripheral',
        brand: knownBrand,
        displayName: dev.name,
        hardwareIdSummary: hwSummary,
        busType: dev.busType,
        driverVersion: dev.driverVersion,
        driverProvider: dev.driverProvider,
        driverInfName: dev.driverInfName,
        problemCode: dev.problemCode,
        status: dev.problemCode !== 0 ? 'missing-driver' : knownBrand ? 'model-unconfirmed' : 'working-windows-hid',
        statusSummary:
          dev.problemCode !== 0
            ? `Dispositivo reportou código de problema ${dev.problemCode} no Windows.`
            : knownBrand
              ? `Modelo da marca ${knownBrand} não confirmado no catálogo verificado (${hwSummary}). Funcionando com driver HID nativo do Windows.`
              : 'Funcionando com driver do Windows (HID nativo). Nenhum pacote adicional necessário.',
        requiresModelConfirmation: Boolean(knownBrand),
        confirmedModelId: null,
        ambiguousModelOptions: [],
        offers: []
      });
      continue;
    }

    // Caso 3: Modelo confirmado no catálogo oficial
    const offers: DriverOffer[] = [];
    let hasAppUpdate = false;

    if (effectiveModel.companionApp) {
      const appDef = effectiveModel.companionApp;
      const installed = appById.get(appDef.appId);
      const cmp =
        installed?.installed && installed.version && appDef.latestVersion
          ? compareVersions(installed.version, appDef.latestVersion)
          : null;

      const hasVerifiedMetadata = Boolean(appDef.downloadUrl && appDef.expectedPublisher);
      let actionLabel: DriverOffer['actionLabel'] = 'Consultar página oficial';
      let selectable = false;
      let delivery: DriverOffer['delivery'] = 'manual-link';

      if (hasVerifiedMetadata) {
        delivery = 'assisted-exe';
        if (!installed?.installed) {
          actionLabel = 'Instalar';
          selectable = true;
          hasAppUpdate = true;
        } else if (cmp !== null && cmp < 0) {
          actionLabel = 'Atualizar';
          selectable = true;
          hasAppUpdate = true;
        } else if (cmp !== null && cmp >= 0) {
          actionLabel = 'Atualizado';
          selectable = false;
        } else {
          actionLabel = 'Consultar página oficial';
          delivery = 'manual-link';
          selectable = false;
        }
      } else if (installed?.installed) {
        actionLabel = cmp !== null && cmp >= 0 ? 'Atualizado' : 'Consultar página oficial';
      }

      const offerId = `app-${effectiveModel.modelId}-${appDef.appId}`;
      const ignored = isIgnored(ignoredVersions, dev.instanceId, offerId, appDef.latestVersion);
      if (ignored) {
        selectable = false;
        hasAppUpdate = false;
      }

      offers.push({
        offerId,
        kind: 'config-app',
        delivery,
        actionLabel,
        title: appDef.title,
        sourceLabel: appDef.sourceLabel,
        sourceUrl: appDef.sourceUrl,
        downloadUrl: appDef.downloadUrl,
        expectedPublisher: appDef.expectedPublisher,
        expectedSha256: appDef.expectedSha256,
        installerArgs: appDef.installerArgs ?? [],
        currentVersion: installed?.installed ? installed.version ?? 'Instalado' : null,
        proposedVersion: appDef.latestVersion,
        requiresAdmin: true,
        requiresReboot: false,
        isNetworkDisruptive: false,
        selectable,
        ignored,
        compatibilityReason: hasVerifiedMetadata
          ? `Correspondência confirmada por ${hwSummary} (${effectiveModel.modelName}) com instalador oficial verificado (${appDef.expectedPublisher}).`
          : `Correspondência confirmada por ${hwSummary} (${effectiveModel.modelName}${effectiveModel.hardwareRevisionHint ? ` — ${effectiveModel.hardwareRevisionHint}` : ''}). O fabricante não publica metadados verificáveis de versão/assinatura; consulte a página oficial para instalação manual.`
      });
    }

    if (effectiveModel.webConfigurator) {
      offers.push({
        offerId: `web-${effectiveModel.modelId}`,
        kind: 'web-configurator',
        delivery: 'web-link',
        actionLabel: 'Abrir configurador oficial',
        title: effectiveModel.webConfigurator.title,
        sourceLabel: `${effectiveModel.brand} (WebHID Oficial)`,
        sourceUrl: effectiveModel.webConfigurator.url,
        downloadUrl: null,
        expectedPublisher: null,
        expectedSha256: null,
        installerArgs: [],
        currentVersion: null,
        proposedVersion: null,
        requiresAdmin: false,
        requiresReboot: false,
        isNetworkDisruptive: false,
        selectable: false,
        ignored: false,
        compatibilityReason:
          'Configurador oficial no navegador padrão. Você autoriza o acesso ao periférico diretamente pelo fluxo do navegador.'
      });
    }

    if (effectiveModel.firmwarePage) {
      offers.push({
        offerId: `fw-${effectiveModel.modelId}`,
        kind: 'firmware',
        delivery: 'manual-link',
        actionLabel: 'Consultar página oficial',
        title: effectiveModel.firmwarePage.title,
        sourceLabel: `${effectiveModel.brand} (Firmware — Somente consulta)`,
        sourceUrl: effectiveModel.firmwarePage.url,
        downloadUrl: null,
        expectedPublisher: null,
        expectedSha256: null,
        installerArgs: [],
        currentVersion: null,
        proposedVersion: null,
        requiresAdmin: false,
        requiresReboot: false,
        isNetworkDisruptive: false,
        selectable: false,
        ignored: false,
        compatibilityReason:
          'Categoria identificada como Firmware. A gravação de firmware não é automatizada pelo CoreShift; siga as instruções oficiais do fabricante.'
      });
    }

    const status =
      dev.problemCode !== 0
        ? 'missing-driver'
        : hasAppUpdate
          ? 'update-available'
          : 'working-windows-hid';

    result.push({
      deviceId,
      instanceId: dev.instanceId,
      tab: 'peripherals',
      category: 'peripheral',
      brand: effectiveModel.brand,
      displayName: effectiveModel.modelName,
      hardwareIdSummary: hwSummary,
      busType: dev.busType,
      driverVersion: dev.driverVersion,
      driverProvider: dev.driverProvider,
      driverInfName: dev.driverInfName,
      problemCode: dev.problemCode,
      status,
      statusSummary:
        dev.problemCode !== 0
          ? `Dispositivo com código de problema ${dev.problemCode}.`
          : 'Funcionando com driver do Windows (HID nativo). Software de configuração e links oficiais disponíveis separadamente.',
      requiresModelConfirmation: false,
      confirmedModelId: confirmedModelId ?? effectiveModel.modelId,
      ambiguousModelOptions: [],
      offers
    });
  }

  return result;
}
