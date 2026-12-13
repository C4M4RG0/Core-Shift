import type {
  DeepCleanCategoryId,
  DeepCleanRisk,
  DeepCleanSessionStatus
} from '@shared/types/deep-clean';

export const CATEGORY_LABELS: Record<DeepCleanCategoryId, string> = {
  'windows-temp': 'Temporários do Windows',
  'windows-diagnostics': 'Diagnósticos e relatórios',
  'windows-caches': 'Caches do sistema',
  'windows-update': 'Resíduos de atualização',
  browsers: 'Navegadores',
  'gpu-shaders': 'GPU e shaders',
  games: 'Jogos e launchers',
  'apps-dev': 'Apps e desenvolvimento',
  'external-catalog': 'Catálogo externo'
};

export const RISK_META: Record<DeepCleanRisk, { label: string; color: string }> = {
  safe: { label: 'Seguro', color: 'var(--ok)' },
  moderate: { label: 'Moderado', color: 'var(--warn)' },
  advanced: { label: 'Avançado', color: 'var(--danger)' },
  protected: { label: 'Protegido', color: 'var(--accent)' }
};

export const STATUS_META: Record<DeepCleanSessionStatus, { label: string; color: string; bg: string }> = {
  running: { label: 'Varrendo…', color: 'var(--accent)', bg: 'var(--accent-soft)' },
  completed: { label: 'Varredura completa', color: 'var(--ok)', bg: 'rgba(52,211,153,0.14)' },
  partial: { label: 'Varredura parcial', color: 'var(--warn)', bg: 'rgba(245,165,36,0.14)' },
  cancelled: { label: 'Cancelada', color: 'var(--text-muted)', bg: 'var(--bg-elevated)' },
  failed: { label: 'Falhou', color: 'var(--danger)', bg: 'rgba(244,63,94,0.14)' }
};

export const PAGE_SIZE = 50;
