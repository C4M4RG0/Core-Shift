import {
  AlertTriangle,
  Archive,
  CheckSquare,
  Download,
  FolderSearch,
  HardDrive,
  RefreshCw,
  ShieldCheck,
  Square,
  StopCircle
} from 'lucide-react';
import type {
  DeepCleanCategoryId,
  DeepCleanExecutionReport,
  DeepCleanQuarantineSummary,
  DeepCleanRule,
  DeepCleanScanMode,
  DeepCleanScanSession,
  DeepCleanVolumeInfo,
  ExternalCatalogStatus
} from '@shared/types/deep-clean';
import { formatBytes } from '@renderer/lib/format';
import { CATEGORY_LABELS } from './deep-clean-ui-constants';

interface DeepCleanControlsPanelProps {
  catalogVersion: string;
  rulesCount: number;
  mode: DeepCleanScanMode;
  session: DeepCleanScanSession | null;
  execReport: DeepCleanExecutionReport | null;
  quarantine: DeepCleanQuarantineSummary | null;
  volumes: readonly DeepCleanVolumeInfo[];
  loadingVolumes: boolean;
  selectedVolumeIds: ReadonlySet<string>;
  volumesChangedSinceScan: boolean;
  customCategories: ReadonlySet<DeepCleanCategoryId>;
  extCatalog: ExternalCatalogStatus | null;
  onChangeMode: (mode: DeepCleanScanMode) => void;
  onStartScan: () => void;
  onCancelScan: () => void;
  onToggleQuarantine: () => void;
  onToggleOfficial: () => void;
  onExportPreview: () => void;
  onRefreshVolumes: () => void;
  onToggleVolume: (volumeId: string) => void;
  onToggleCustomCategory: (cat: DeepCleanCategoryId) => void;
  onImportExternalCatalog: () => Promise<void>;
  onToggleExternalCatalog: (enabled: boolean) => Promise<void>;
  onUpdateRules?: (rules: DeepCleanRule[]) => void;
}

export function DeepCleanControlsPanel({
  catalogVersion,
  rulesCount,
  mode,
  session,
  execReport,
  quarantine,
  volumes,
  loadingVolumes,
  selectedVolumeIds,
  volumesChangedSinceScan,
  customCategories,
  extCatalog,
  onChangeMode,
  onStartScan,
  onCancelScan,
  onToggleQuarantine,
  onToggleOfficial,
  onExportPreview,
  onRefreshVolumes,
  onToggleVolume,
  onToggleCustomCategory,
  onImportExternalCatalog,
  onToggleExternalCatalog
}: DeepCleanControlsPanelProps) {
  return (
    <div className="card p-4 space-y-3 text-xs">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="space-y-0.5">
          <div className="font-semibold text-sm flex items-center gap-2">
            <FolderSearch className="w-4 h-4 text-[var(--accent)]" />
            Deep Clean — Varredura, Plano Imutável e Quarentena (catálogo v{catalogVersion || '1.0.0'})
          </div>
          <p className="text-[var(--text-secondary)]">
            {rulesCount} regra(s) declarativas com revalidação anti-TOCTOU, plano imutável por ID e quarentena com
            restauração sem sobrescrever conflitos.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <select
            aria-label="Modo de varredura"
            value={mode}
            disabled={session?.status === 'running' || Boolean(execReport?.running)}
            onChange={(e) => onChangeMode(e.target.value as DeepCleanScanMode)}
            className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)]"
          >
            <option value="quick">Limpeza rápida (regras seguras)</option>
            <option value="deep">Limpeza profunda (todas as regras)</option>
            <option value="custom">Personalizada (escolher categorias)</option>
          </select>

          {session?.status === 'running' ? (
            <button
              type="button"
              onClick={onCancelScan}
              className="cs-focus-ring inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--warn)] text-[var(--warn)] cursor-pointer"
            >
              <StopCircle className="w-3.5 h-3.5" />
              Cancelar varredura
            </button>
          ) : (
            <button
              type="button"
              disabled={Boolean(execReport?.running) || selectedVolumeIds.size === 0}
              onClick={onStartScan}
              className="cs-focus-ring inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg font-medium text-[#061210] cursor-pointer disabled:opacity-40"
              style={{ backgroundColor: 'var(--accent)' }}
            >
              <FolderSearch className="w-3.5 h-3.5" />
              Iniciar varredura
            </button>
          )}

          <button
            type="button"
            onClick={onToggleQuarantine}
            className="cs-focus-ring inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] cursor-pointer mono-num"
          >
            <Archive className="w-3.5 h-3.5 text-[var(--accent)]" />
            Quarentena ({quarantine?.activeCount ?? 0} • {formatBytes(quarantine?.occupiedBytes ?? 0)})
          </button>

          <button
            type="button"
            onClick={onToggleOfficial}
            className="cs-focus-ring inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] cursor-pointer"
          >
            <ShieldCheck className="w-3.5 h-3.5 text-[var(--accent)]" />
            Ações oficiais Windows
          </button>

          {session && session.status !== 'running' && (
            <button
              type="button"
              onClick={onExportPreview}
              className="cs-focus-ring inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Exportar prévia
            </button>
          )}
        </div>
      </div>

      {/* Etapa 3: Discos a escanear (identidade estável por volume) */}
      <div className="pt-2.5 border-t border-[var(--border-subtle)] space-y-2">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="font-medium text-[var(--text-primary)] flex items-center gap-1.5">
            <HardDrive className="w-3.5 h-3.5 text-[var(--accent)]" />
            Discos a escanear ({selectedVolumeIds.size} selecionado(s))
          </div>
          <button
            type="button"
            disabled={loadingVolumes || session?.status === 'running'}
            onClick={onRefreshVolumes}
            className="cs-focus-ring inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[11px] text-[var(--text-secondary)] cursor-pointer disabled:opacity-40"
          >
            <RefreshCw className={`w-3 h-3 ${loadingVolumes ? 'animate-spin' : ''}`} />
            Atualizar discos
          </button>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {volumes.map((vol) => {
            const checked = selectedVolumeIds.has(vol.volumeId);
            return (
              <button
                key={vol.volumeId}
                type="button"
                disabled={!vol.accessible || session?.status === 'running' || Boolean(execReport?.running)}
                onClick={() => onToggleVolume(vol.volumeId)}
                title={vol.statusNote ?? `${vol.letter} ${vol.label ?? ''} (${vol.volumeId})`}
                className="cs-focus-ring inline-flex items-center gap-2 px-2.5 py-1.5 rounded-lg border text-left cursor-pointer disabled:opacity-45"
                style={{
                  borderColor: checked ? 'var(--accent)' : 'var(--border-subtle)',
                  backgroundColor: checked ? 'var(--accent-soft)' : 'var(--bg-elevated)'
                }}
              >
                {checked ? (
                  <CheckSquare className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
                ) : (
                  <Square className="w-3.5 h-3.5 text-[var(--text-secondary)] shrink-0" />
                )}
                <div className="leading-tight">
                  <div className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--text-primary)]">
                    <span className="mono-num">{vol.letter}</span>
                    {vol.label && <span>{vol.label}</span>}
                    {vol.isSystemVolume && (
                      <span className="px-1 py-0.2 rounded bg-[var(--bg-surface)] text-[10px] text-[var(--accent)]">
                        Sistema
                      </span>
                    )}
                    {!vol.accessible && (
                      <span className="px-1 py-0.2 rounded bg-[var(--bg-surface)] text-[10px] text-[var(--danger)]">
                        Indisponível
                      </span>
                    )}
                  </div>
                  <div className="text-[10px] mono-num text-[var(--text-muted)]">
                    {vol.totalBytes !== null
                      ? `${vol.freeBytes !== null ? `${formatBytes(vol.freeBytes)} livre de ` : ''}${formatBytes(vol.totalBytes)}`
                      : vol.statusNote ?? 'Capacidade indisponível'}
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        <div className="text-[10.5px] text-[var(--text-muted)]">
          O scanner consulta somente as raízes autorizadas pelas regras nos discos marcados (regras de sistema/perfil
          do Windows só rodam quando o volume do sistema está selecionado). Escolher um disco inteiro não torna todos
          os arquivos elegíveis para limpeza — para inspecionar um disco completo, use <strong>Análise de armazenamento</strong>.
        </div>

        {volumesChangedSinceScan && (
          <div className="p-2.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--warn)]/60 text-[11px] text-[var(--warn)] flex items-center justify-between gap-2 flex-wrap">
            <span className="inline-flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              Os discos selecionados mudaram após a última varredura. O plano anterior foi invalidado — execute uma
              nova varredura para atualizar a prévia.
            </span>
            <button
              type="button"
              disabled={selectedVolumeIds.size === 0 || Boolean(execReport?.running)}
              onClick={onStartScan}
              className="cs-focus-ring px-2.5 py-1 rounded-lg font-medium text-[#061210] cursor-pointer disabled:opacity-40"
              style={{ backgroundColor: 'var(--accent)' }}
            >
              Nova varredura
            </button>
          </div>
        )}
      </div>

      {/* Seleção de categorias e catálogo externo no modo Personalizada */}
      {mode === 'custom' && (
        <div className="pt-2.5 border-t border-[var(--border-subtle)] space-y-2.5">
          <div className="flex items-center gap-2 flex-wrap">
            {(Object.keys(CATEGORY_LABELS) as DeepCleanCategoryId[]).map((cat) => {
              const active = customCategories.has(cat);
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => onToggleCustomCategory(cat)}
                  className="cs-focus-ring px-2.5 py-1 rounded-lg border text-[11px] cursor-pointer"
                  style={{
                    borderColor: active ? 'var(--accent)' : 'var(--border-subtle)',
                    backgroundColor: active ? 'var(--accent-soft)' : 'var(--bg-elevated)'
                  }}
                >
                  {CATEGORY_LABELS[cat]}
                </button>
              );
            })}
          </div>

          <div className="flex items-center justify-between flex-wrap gap-2 text-[11px] text-[var(--text-secondary)]">
            <span>
              Catálogo externo (Winapp2 .ini):{' '}
              {extCatalog?.installed
                ? `${extCatalog.sourceLabel} (${extCatalog.acceptedCount} aceitas, ${extCatalog.rejectedCount} rejeitadas) — ${extCatalog.enabled ? 'Ativo' : 'Inativo'}`
                : 'Nenhum importado'}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void onImportExternalCatalog()}
                className="cs-focus-ring px-2.5 py-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] cursor-pointer"
              >
                Importar .ini…
              </button>
              {extCatalog?.installed && (
                <button
                  type="button"
                  onClick={() => void onToggleExternalCatalog(!extCatalog.enabled)}
                  className="cs-focus-ring px-2.5 py-1 rounded border border-[var(--accent)]/60 bg-[var(--bg-elevated)] text-[var(--accent)] cursor-pointer"
                >
                  {extCatalog.enabled ? 'Desativar externo' : 'Ativar externo'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
