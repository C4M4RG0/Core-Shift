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
import { Button, Panel, Select } from '@renderer/components/ui';
import { pluralPt } from '@shared/lib/plural-pt';
import { formatBytes } from '@renderer/lib/format';
import { CATEGORY_LABELS } from './deep-clean-ui-constants';

const SCAN_MODE_OPTIONS = [
  { value: 'quick', label: 'Limpeza rápida (regras seguras)' },
  { value: 'deep', label: 'Limpeza profunda (todas as regras)' },
  { value: 'custom', label: 'Personalizada (escolher categorias)' }
];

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
    <Panel className="space-y-3 text-[12.5px]">
      <div className="flex items-end justify-between flex-wrap gap-3">
        <div className="space-y-0.5">
          <div className="font-semibold text-[14px] text-[var(--text-primary)] flex items-center gap-2">
            <FolderSearch className="w-4 h-4 text-[var(--accent)]" aria-hidden="true" />
            Deep Clean — Varredura, plano imutável e quarentena (catálogo v{catalogVersion || '1.0.0'})
          </div>
          <p className="text-[var(--text-secondary)]">
            {pluralPt(rulesCount, 'regra declarativa', 'regras declarativas')} com revalidação anti-TOCTOU, plano imutável por ID e quarentena com
            restauração sem sobrescrever conflitos.
          </p>
        </div>

        <div className="flex items-end gap-2 flex-wrap">
          <Select
            label="Modo de varredura"
            value={mode}
            disabled={session?.status === 'running' || Boolean(execReport?.running)}
            onChange={(e) => onChangeMode(e.target.value as DeepCleanScanMode)}
            options={SCAN_MODE_OPTIONS}
          />

          {session?.status === 'running' ? (
            <Button
              size="sm"
              variant="secondary"
              icon={<StopCircle className="w-3.5 h-3.5 text-[var(--warn)]" />}
              onClick={onCancelScan}
            >
              Cancelar varredura
            </Button>
          ) : (
            <Button
              size="sm"
              variant="primary"
              disabled={Boolean(execReport?.running) || selectedVolumeIds.size === 0}
              icon={<FolderSearch className="w-3.5 h-3.5" />}
              onClick={onStartScan}
            >
              Iniciar varredura
            </Button>
          )}

          <Button
            size="sm"
            variant="secondary"
            icon={<Archive className="w-3.5 h-3.5" />}
            onClick={onToggleQuarantine}
            className="mono-num"
          >
            Quarentena ({quarantine?.activeCount ?? 0} • {formatBytes(quarantine?.occupiedBytes ?? 0)})
          </Button>

          <Button
            size="sm"
            variant="secondary"
            icon={<ShieldCheck className="w-3.5 h-3.5" />}
            onClick={onToggleOfficial}
          >
            Ações oficiais Windows
          </Button>

          {session && session.status !== 'running' && (
            <Button
              size="sm"
              variant="secondary"
              icon={<Download className="w-3.5 h-3.5" />}
              onClick={onExportPreview}
            >
              Exportar prévia
            </Button>
          )}
        </div>
      </div>

      {/* Discos a escanear (identidade estável por volume) */}
      <div className="pt-2.5 border-t border-[var(--border-subtle)] space-y-2">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="font-medium text-[var(--text-primary)] flex items-center gap-1.5">
            <HardDrive className="w-3.5 h-3.5 text-[var(--accent)]" aria-hidden="true" />
            Discos a escanear ({pluralPt(selectedVolumeIds.size, 'selecionado', 'selecionados')})
          </div>
          <Button
            size="sm"
            variant="ghost"
            disabled={loadingVolumes || session?.status === 'running'}
            icon={<RefreshCw className={`w-3 h-3 ${loadingVolumes ? 'animate-spin' : ''}`} />}
            onClick={onRefreshVolumes}
          >
            Atualizar discos
          </Button>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {volumes.map((vol) => {
            const checked = selectedVolumeIds.has(vol.volumeId);
            return (
              <Button
                key={vol.volumeId}
                size="sm"
                variant={checked ? 'secondary' : 'ghost'}
                aria-pressed={checked}
                disabled={!vol.accessible || session?.status === 'running' || Boolean(execReport?.running)}
                onClick={() => onToggleVolume(vol.volumeId)}
                title={vol.statusNote ?? `${vol.letter} ${vol.label ?? ''} (${vol.volumeId})`}
                className={`h-auto py-1.5 px-2.5 text-left border ${
                  checked
                    ? 'border-[var(--accent-border)] bg-[var(--accent-soft)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)]'
                }`}
              >
                <span className="inline-flex items-center gap-2">
                  {checked ? (
                    <CheckSquare className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" aria-hidden="true" />
                  ) : (
                    <Square className="w-3.5 h-3.5 text-[var(--text-secondary)] shrink-0" aria-hidden="true" />
                  )}
                  <span className="leading-tight">
                    <span className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--text-primary)]">
                      <span className="mono-num">{vol.letter}</span>
                      {vol.label && <span>{vol.label}</span>}
                      {vol.isSystemVolume && (
                        <span className="px-1 rounded-[var(--radius-control)] bg-[var(--bg-surface)] text-[11px] text-[var(--accent)]">
                          Sistema
                        </span>
                      )}
                      {vol.isExternal && (
                        <span className="px-1 rounded-[var(--radius-control)] bg-[var(--bg-surface)] text-[11px] text-[var(--warn)]">
                          {vol.busType ? `Externo (${vol.busType})` : 'Externo (USB)'}
                        </span>
                      )}
                      {!vol.accessible && (
                        <span className="px-1 rounded-[var(--radius-control)] bg-[var(--bg-surface)] text-[11px] text-[var(--danger)]">
                          Indisponível
                        </span>
                      )}
                    </span>
                    <span className="block text-[11px] mono-num text-[var(--text-muted)]">
                      {vol.totalBytes !== null
                        ? `${vol.freeBytes !== null ? `${formatBytes(vol.freeBytes)} livre de ` : ''}${formatBytes(vol.totalBytes)}`
                        : vol.statusNote ?? 'Capacidade indisponível'}
                    </span>
                  </span>
                </span>
              </Button>
            );
          })}
        </div>

        <div className="text-[11px] text-[var(--text-muted)]">
          O scanner consulta somente as raízes autorizadas pelas regras nos discos marcados (regras de sistema/perfil
          do Windows só rodam quando o volume do sistema está selecionado). Escolher um disco inteiro não torna todos
          os arquivos elegíveis para limpeza — para inspecionar um disco completo, use <strong>Análise de armazenamento</strong>.
        </div>

        {volumesChangedSinceScan && (
          <div className="p-2.5 rounded-[var(--radius-control)] bg-[var(--bg-elevated)] border border-[var(--warn)] text-[11px] text-[var(--warn)] flex items-center justify-between gap-2 flex-wrap">
            <span className="inline-flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              Os discos selecionados mudaram após a última varredura. O plano anterior foi invalidado — execute uma
              nova varredura para atualizar a prévia.
            </span>
            <Button
              size="sm"
              variant="primary"
              disabled={selectedVolumeIds.size === 0 || Boolean(execReport?.running)}
              onClick={onStartScan}
            >
              Iniciar nova varredura
            </Button>
          </div>
        )}
      </div>

      {/* Seleção de categorias e catálogo externo no modo Personalizada */}
      {mode === 'custom' && (
        <div className="pt-2.5 border-t border-[var(--border-subtle)] space-y-2.5">
          <div className="flex items-center gap-1.5 flex-wrap">
            {(Object.keys(CATEGORY_LABELS) as DeepCleanCategoryId[]).map((cat) => {
              const active = customCategories.has(cat);
              return (
                <Button
                  key={cat}
                  size="sm"
                  variant={active ? 'secondary' : 'ghost'}
                  aria-pressed={active}
                  onClick={() => onToggleCustomCategory(cat)}
                  className={
                    active
                      ? 'border border-[var(--accent-border)] bg-[var(--accent-soft)]'
                      : 'border border-[var(--border-subtle)]'
                  }
                >
                  {CATEGORY_LABELS[cat]}
                </Button>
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
              <Button size="sm" variant="secondary" onClick={() => void onImportExternalCatalog()}>
                Importar .ini…
              </Button>
              {extCatalog?.installed && (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => void onToggleExternalCatalog(!extCatalog.enabled)}
                >
                  {extCatalog.enabled ? 'Desativar externo' : 'Ativar externo'}
                </Button>
              )}
            </div>
          </div>
        </div>
      )}
    </Panel>
  );
}
