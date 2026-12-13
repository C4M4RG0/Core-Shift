import type {
  DriverDeviceStatus,
  DriverOfferKind,
  DriverQueueItemStatus
} from '@shared/types/drivers-center';

export const DEVICE_STATUS_META: Record<DriverDeviceStatus, { label: string; color: string }> = {
  'awaiting-query': { label: 'Aguardando consulta', color: 'var(--text-secondary)' },
  'update-available': { label: 'Atualização compatível encontrada', color: 'var(--accent)' },
  'up-to-date': { label: 'Atualizado', color: 'var(--ok)' },
  'no-update-found': { label: 'Sem atualização nas fontes consultadas', color: 'var(--ok)' },
  'windows-native-driver': { label: 'Driver nativo do Windows em uso', color: 'var(--ok)' },
  'gpu-audio-redirect': { label: 'Áudio da GPU — Drivers de vídeo', color: 'var(--accent)' },
  'incompatible-candidate': { label: 'Candidato incompatível', color: 'var(--danger)' },
  'source-unavailable': { label: 'Fonte indisponível', color: 'var(--warn)' },
  'missing-driver': { label: 'Driver ausente / com erro', color: 'var(--danger)' },
  'working-windows-hid': { label: 'Funcionando com driver do Windows', color: 'var(--ok)' },
  'model-unconfirmed': { label: 'Modelo não confirmado', color: 'var(--warn)' },
  inconclusive: { label: 'Compatibilidade inconclusiva', color: 'var(--warn)' },
  'inventory-only': { label: 'Somente inventário (boot/armazenamento)', color: 'var(--text-muted)' }
};

export const SOURCE_STATUS_LABEL: Record<string, { label: string; color: string }> = {
  ok: { label: 'Respondido', color: 'var(--ok)' },
  'no-results': { label: 'Sem ofertas', color: 'var(--ok)' },
  'policy-blocked': { label: 'Bloqueado por política', color: 'var(--warn)' },
  timeout: { label: 'Timeout', color: 'var(--warn)' },
  unavailable: { label: 'Indisponível', color: 'var(--danger)' },
  inconclusive: { label: 'Inconclusivo', color: 'var(--warn)' },
  'not-consulted': { label: 'Não consultado', color: 'var(--text-muted)' },
  canceled: { label: 'Cancelado', color: 'var(--text-muted)' }
};

export const OFFER_KIND_LABEL: Record<DriverOfferKind, string> = {
  'device-driver': 'Driver do dispositivo',
  'config-app': 'Aplicativo de configuração',
  'web-configurator': 'Configurador web',
  firmware: 'Firmware (somente consulta)'
};

export const QUEUE_STATUS_META: Record<DriverQueueItemStatus, { label: string; color: string }> = {
  queued: { label: 'Na fila', color: 'var(--text-secondary)' },
  downloading: { label: 'Baixando pacote oficial', color: 'var(--accent)' },
  verifying: { label: 'Validando hash e assinatura', color: 'var(--accent)' },
  'backing-up': { label: 'Exportando driver atual', color: 'var(--accent)' },
  installing: { label: 'Instalando', color: 'var(--accent)' },
  installed: { label: 'Instalado e confirmado', color: 'var(--ok)' },
  'kept-by-windows': { label: 'Mantido pelo Windows', color: 'var(--warn)' },
  'reboot-required': { label: 'Reinicialização necessária', color: 'var(--warn)' },
  failed: { label: 'Falhou', color: 'var(--danger)' },
  inconclusive: { label: 'Resultado inconclusivo', color: 'var(--warn)' },
  'not-started': { label: 'Não iniciado', color: 'var(--text-muted)' },
  'manual-opened': { label: 'Página oficial aberta', color: 'var(--text-secondary)' }
};

export const PLATFORM_LABEL = {
  'oem-laptop': 'Notebook OEM',
  'oem-desktop': 'Desktop OEM',
  'custom-desktop': 'PC montado (placa-mãe avulsa)',
  unknown: 'Plataforma não identificada'
} as const;
