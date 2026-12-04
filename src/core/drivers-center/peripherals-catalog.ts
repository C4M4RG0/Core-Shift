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
  pids: string[];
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

/**
 * Catálogo explícito de periféricos com correspondência verificável por VID/PID.
 * Nenhuma oferta é atribuída por heurística vaga de nome.
 */
export const PERIPHERALS_CATALOG: readonly PeripheralModelDefinition[] = [
  // ==================== LOGITECH (VID 046D) ====================
  {
    modelId: 'logitech-g-pro-x-superlight',
    brand: 'Logitech',
    modelName: 'Logitech G PRO X SUPERLIGHT',
    vid: '046D',
    pids: ['C094'],
    companionApp: {
      appId: 'logitech-ghub',
      title: 'Logitech G HUB',
      sourceLabel: 'Logitech G (Oficial)',
      sourceUrl: 'https://www.logitechg.com/pt-br/innovation/g-hub.html',
      downloadUrl: 'https://download01.logi.com/web/ftp/pub/techsupport/gaming/lghub_installer.exe',
      expectedPublisher: 'Logitech',
      expectedSha256: null,
      latestVersion: '2025.1.0',
      installerArgs: []
    },
    firmwarePage: {
      title: 'Firmware oficial via Logitech G HUB / Suporte Logitech',
      url: 'https://support.logi.com/'
    }
  },
  {
    modelId: 'logitech-g502-hero',
    brand: 'Logitech',
    modelName: 'Logitech G502 HERO',
    vid: '046D',
    pids: ['C08B'],
    companionApp: {
      appId: 'logitech-ghub',
      title: 'Logitech G HUB',
      sourceLabel: 'Logitech G (Oficial)',
      sourceUrl: 'https://www.logitechg.com/pt-br/innovation/g-hub.html',
      downloadUrl: 'https://download01.logi.com/web/ftp/pub/techsupport/gaming/lghub_installer.exe',
      expectedPublisher: 'Logitech',
      expectedSha256: null,
      latestVersion: '2025.1.0',
      installerArgs: []
    }
  },
  {
    modelId: 'logitech-mx-master-3s',
    brand: 'Logitech',
    modelName: 'Logitech MX Master 3S',
    vid: '046D',
    pids: ['B034'],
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
      { modelId: 'logitech-g-pro-x-superlight', label: 'Logitech G PRO X SUPERLIGHT (Linha G — G HUB)' },
      { modelId: 'logitech-g502-hero', label: 'Logitech G502 / Linha G Wireless (G HUB)' },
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

  // ==================== AULA (VID 258A / 3554) ====================
  {
    modelId: 'aula-f75',
    brand: 'AULA',
    modelName: 'AULA F75',
    vid: '258A',
    pids: ['010C'],
    hardwareRevisionHint: 'F75 Tri-Mode',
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
    modelName: 'Periférico com controlador compartilhado (VID 258A)',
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
    pids: ['FA60'],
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

/**
 * Resolve periféricos detectados no PnP para ofertas explícitas e auditáveis.
 * Agrupa múltiplas interfaces compostas (MI_00, MI_01...) do mesmo periférico físico.
 */
export function resolvePeripherals(
  devices: readonly PnpDeviceRaw[],
  companionApps: readonly CompanionAppPresence[],
  confirmedModels: ReadonlyMap<string, string>,
  ignoredVersions: readonly IgnoredDriverVersionRecord[]
): ResolvedDriverDevice[] {
  const appById = new Map(companionApps.map((a) => [a.appId, a]));
  const result: ResolvedDriverDevice[] = [];
  const seenKeys = new Set<string>();

  for (const dev of devices) {
    const isPeripheralClass =
      dev.deviceClass === 'HIDClass' ||
      dev.deviceClass === 'Keyboard' ||
      dev.deviceClass === 'Mouse' ||
      (dev.busType === 'USB' && Boolean(dev.vid && KNOWN_PERIPHERAL_VIDS[dev.vid])) ||
      (dev.isBluetooth && Boolean(dev.vid && KNOWN_PERIPHERAL_VIDS[dev.vid]));

    if (!isPeripheralClass) continue;
    if (!dev.vid || !dev.pid) continue;

    // Deduplica interfaces compostas do mesmo VID/PID físico
    const dedupKey = `${dev.vid}:${dev.pid}:${dev.isBluetooth ? 'BT' : 'USB'}`;
    if (seenKeys.has(dedupKey)) continue;
    seenKeys.add(dedupKey);

    const deviceId = `periph-${dev.vid}-${dev.pid}-${dev.isBluetooth ? 'bt' : 'usb'}`.toLowerCase();
    const hwSummary = `VID_${dev.vid}&PID_${dev.pid}${dev.usbInterface ? `&MI_${dev.usbInterface}` : ''}${dev.isBluetooth ? ' (Bluetooth)' : ''}`;

    const matchedModel = PERIPHERALS_CATALOG.find(
      (m) => m.vid === dev.vid && m.pids.includes(dev.pid!)
    );

    const confirmedModelId = confirmedModels.get(dev.instanceId) ?? null;
    const effectiveModel =
      confirmedModelId && PERIPHERALS_BY_MODEL_ID.has(confirmedModelId)
        ? PERIPHERALS_BY_MODEL_ID.get(confirmedModelId)!
        : matchedModel ?? null;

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
      const knownBrand = KNOWN_PERIPHERAL_VIDS[dev.vid] ?? null;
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
              ? `Modelo da marca ${knownBrand} não confirmado no catálogo verificado (VID_${dev.vid}&PID_${dev.pid}). Funcionando com driver HID nativo do Windows.`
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
      } else {
        // Fabricante sem metadados verificáveis de versão/assinatura -> consulta manual
        if (installed?.installed) {
          actionLabel = cmp !== null && cmp >= 0 ? 'Atualizado' : 'Consultar página oficial';
        } else {
          actionLabel = 'Consultar página oficial';
        }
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
