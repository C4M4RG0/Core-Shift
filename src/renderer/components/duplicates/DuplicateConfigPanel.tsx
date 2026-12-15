import { FolderPlus, Play, StopCircle, X } from 'lucide-react';
import type {
  DuplicateDateSource,
  DuplicateDateTolerance,
  DuplicateFileGroup,
  DuplicateNameMode,
  DuplicateScanConfig,
  DuplicateTypeMode
} from '@shared/types/duplicates';
import { buildReadableDuplicateSummary } from '@shared/lib/duplicate-selection';
import { normalizeFolderKey } from '@shared/lib/duplicate-folders';
import {
  Button,
  Checkbox,
  Panel,
  SegmentedControl,
  Select,
  TextField,
  type SegmentedOption
} from '@renderer/components/ui';

const NAME_OPTIONS: readonly SegmentedOption<DuplicateNameMode>[] = [
  { value: 'off', label: 'Ignorar' },
  { value: 'exact', label: 'Nome exato' },
  { value: 'case-insensitive', label: 'Sem maiúsculas' },
  { value: 'ignore-copy-suffix', label: 'Ignorar cópias' }
];

const TYPE_OPTIONS: readonly SegmentedOption<DuplicateTypeMode>[] = [
  { value: 'off', label: 'Qualquer tipo' },
  { value: 'same-extension', label: 'Mesma extensão' }
];

const DATE_SOURCE_OPTIONS: readonly SegmentedOption<DuplicateDateSource>[] = [
  { value: 'modified', label: 'Modificação' },
  { value: 'created', label: 'Criação' },
  { value: 'exif-captured', label: 'Captura (EXIF)' }
];

const FILE_GROUPS: Array<{ id: DuplicateFileGroup; label: string }> = [
  { id: 'images', label: 'Imagens' },
  { id: 'videos', label: 'Vídeos' },
  { id: 'audio', label: 'Áudio' },
  { id: 'documents', label: 'Documentos' },
  { id: 'archives', label: 'Compactados' }
];

const DATE_TOLERANCE_OPTIONS = [
  { value: 'ignore', label: 'Ignorar data' },
  { value: 'exact', label: 'Mesmo instante' },
  { value: 'same-hour', label: 'Mesma hora' },
  { value: 'same-day', label: 'Mesmo dia' },
  { value: 'within-hours', label: 'Até N horas de diferença' },
  { value: 'within-days', label: 'Até N dias de diferença' }
];

export function DuplicateConfigPanel({
  config,
  running,
  missingRoots,
  onChange,
  onAddRoot,
  onRemoveRoot,
  onAddExcluded,
  onRemoveExcluded,
  onStart,
  onCancel
}: {
  config: DuplicateScanConfig;
  running: boolean;
  missingRoots?: ReadonlySet<string>;
  onChange: (next: DuplicateScanConfig) => void;
  onAddRoot: () => void;
  onRemoveRoot: (path: string) => void;
  onAddExcluded: () => void;
  onRemoveExcluded: (path: string) => void;
  onStart: () => void;
  onCancel: () => void;
}) {
  const { criteria, filters } = config;
  const activeGroups = filters.fileGroups ?? [];

  const toggleGroup = (grp: DuplicateFileGroup) => {
    const next = activeGroups.includes(grp)
      ? activeGroups.filter((g) => g !== grp)
      : [...activeGroups, grp];
    onChange({
      ...config,
      filters: { ...filters, fileGroups: next.length > 0 ? next : undefined }
    });
  };

  const validRoots = config.roots.filter((r) => !missingRoots?.has(normalizeFolderKey(r)));
  const summary = buildReadableDuplicateSummary({ ...config, roots: validRoots });
  const canStart = validRoots.length > 0 && !running;

  return (
    <Panel
      title="Configuração da busca"
      description="Combine critérios de nome, tipo, data e conteúdo. A última configuração fica salva automaticamente."
      className="space-y-4"
    >
      {/* Pastas de origem e exclusões */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12px] font-semibold text-[var(--text-primary)]">Pastas de origem</span>
            <Button size="sm" variant="secondary" icon={<FolderPlus className="w-3.5 h-3.5" />} onClick={onAddRoot}>
              Adicionar pasta
            </Button>
          </div>
          {config.roots.length === 0 ? (
            <div className="text-[12px] text-[var(--text-muted)] px-3 py-2 rounded-[var(--radius-control)] border border-dashed border-[var(--border-subtle)]">
              Nenhuma pasta selecionada. Clique em Adicionar pasta para escolher onde procurar.
            </div>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {config.roots.map((r) => {
                const isMissing = Boolean(missingRoots?.has(normalizeFolderKey(r)));
                return (
                  <span
                    key={r}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[var(--radius-control)] border text-[11.5px] ${
                      isMissing
                        ? 'bg-[var(--risk-experimental-bg)] border-[var(--danger)] text-[var(--risk-experimental)]'
                        : 'bg-[var(--bg-elevated)] border-[var(--border-subtle)] text-[var(--text-primary)]'
                    }`}
                  >
                    <span className="truncate max-w-[260px] mono-num" title={r}>
                      {r}
                    </span>
                    {isMissing && (
                      <span className="text-[11px] font-medium shrink-0">Pasta não encontrada</span>
                    )}
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label={`Remover pasta ${r}`}
                      className="h-5 w-5 p-0"
                      onClick={() => onRemoveRoot(r)}
                    >
                      <X className="w-3 h-3" />
                    </Button>
                  </span>
                );
              })}
            </div>
          )}
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12px] font-semibold text-[var(--text-primary)]">Pastas excluídas</span>
            <Button size="sm" variant="secondary" icon={<FolderPlus className="w-3.5 h-3.5" />} onClick={onAddExcluded}>
              Excluir pasta
            </Button>
          </div>
          <div className="text-[11px] text-[var(--text-muted)]">
            Por padrão, C:\Windows, Program Files, ProgramData, AppData e a quarentena do CoreShift já são ignorados.
          </div>
          {(config.excludedDirs ?? []).length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {(config.excludedDirs ?? []).map((ex) => (
                <span
                  key={ex}
                  className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-[var(--radius-control)] bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[11px] mono-num text-[var(--text-secondary)]"
                >
                  <span className="truncate max-w-[220px]" title={ex}>
                    {ex}
                  </span>
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={`Remover exclusão ${ex}`}
                    className="h-5 w-5 p-0"
                    onClick={() => onRemoveExcluded(ex)}
                  >
                    <X className="w-3 h-3" />
                  </Button>
                </span>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Critérios combináveis */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-3 border-t border-[var(--border-subtle)]">
        <div className="space-y-2">
          <div className="text-[12px] font-semibold text-[var(--text-primary)]">Nome</div>
          <SegmentedControl
            ariaLabel="Critério de nome"
            options={NAME_OPTIONS}
            value={criteria.nameMode}
            onChange={(nameMode) => onChange({ ...config, criteria: { ...criteria, nameMode } })}
          />
          <Checkbox
            label="Comparar sem a extensão"
            checked={criteria.ignoreExtension}
            onChange={(e) => onChange({ ...config, criteria: { ...criteria, ignoreExtension: e.target.checked } })}
          />
        </div>

        <div className="space-y-2">
          <div className="text-[12px] font-semibold text-[var(--text-primary)]">Tipo (extensão)</div>
          <SegmentedControl
            ariaLabel="Critério de tipo"
            options={TYPE_OPTIONS}
            value={criteria.typeMode}
            onChange={(typeMode) => onChange({ ...config, criteria: { ...criteria, typeMode } })}
          />
          <Checkbox
            label="Usar equivalências (.jpg/.jpeg, .tif/.tiff, .htm/.html)"
            checked={criteria.useExtensionEquivalences}
            onChange={(e) =>
              onChange({ ...config, criteria: { ...criteria, useExtensionEquivalences: e.target.checked } })
            }
          />
        </div>

        <div className="space-y-2">
          <div className="text-[12px] font-semibold text-[var(--text-primary)]">Data</div>
          <SegmentedControl
            ariaLabel="Origem da data"
            options={DATE_SOURCE_OPTIONS}
            value={criteria.dateSource}
            onChange={(dateSource) => onChange({ ...config, criteria: { ...criteria, dateSource } })}
          />
          <div className="flex items-end gap-2 flex-wrap">
            <Select
              label="Tolerância"
              value={criteria.dateTolerance}
              onChange={(e) =>
                onChange({
                  ...config,
                  criteria: { ...criteria, dateTolerance: e.target.value as DuplicateDateTolerance }
                })
              }
              options={DATE_TOLERANCE_OPTIONS}
            />
            {(criteria.dateTolerance === 'within-hours' || criteria.dateTolerance === 'within-days') && (
              <TextField
                label={criteria.dateTolerance === 'within-hours' ? 'Horas' : 'Dias'}
                type="number"
                min={1}
                max={3650}
                value={String(criteria.dateToleranceValue ?? 1)}
                onChange={(e) =>
                  onChange({
                    ...config,
                    criteria: { ...criteria, dateToleranceValue: Math.max(1, Number(e.target.value) || 1) }
                  })
                }
                className="w-24"
              />
            )}
          </div>
        </div>

        <div className="space-y-2">
          <div className="text-[12px] font-semibold text-[var(--text-primary)]">Critérios adicionais e filtro de tipos</div>
          <div className="flex items-center gap-4 flex-wrap">
            <Checkbox
              label="Mesmo tamanho"
              checked={criteria.sameSize}
              onChange={(e) => onChange({ ...config, criteria: { ...criteria, sameSize: e.target.checked } })}
            />
            <Checkbox
              label="Mesmo conteúdo (SHA-256)"
              checked={criteria.sameContent}
              onChange={(e) => onChange({ ...config, criteria: { ...criteria, sameContent: e.target.checked } })}
            />
            <Checkbox
              label="Incluir ocultos e de sistema"
              checked={filters.includeHiddenOrSystem}
              onChange={(e) =>
                onChange({ ...config, filters: { ...filters, includeHiddenOrSystem: e.target.checked } })
              }
            />
          </div>
          <div className="flex items-center gap-3 flex-wrap pt-1">
            {FILE_GROUPS.map((g) => (
              <Checkbox
                key={g.id}
                label={g.label}
                checked={activeGroups.includes(g.id)}
                onChange={() => toggleGroup(g.id)}
              />
            ))}
          </div>
        </div>
      </div>

      {/* Resumo legível + ação */}
      <div className="flex items-center justify-between flex-wrap gap-3 pt-3 border-t border-[var(--border-subtle)]">
        <div className="text-[12px] text-[var(--text-secondary)] flex-1 min-w-[240px]">{summary}</div>
        <div className="flex items-center gap-2 shrink-0">
          {running ? (
            <Button size="sm" variant="danger" icon={<StopCircle className="w-3.5 h-3.5" />} onClick={onCancel}>
              Cancelar busca
            </Button>
          ) : (
            <div className="flex items-center gap-2">
              {!canStart && (
                <span className="text-[11.5px] text-[var(--text-muted)]">Adicione pelo menos uma pasta</span>
              )}
              <Button
                size="sm"
                variant="primary"
                disabled={!canStart}
                title={!canStart ? 'Adicione pelo menos uma pasta' : undefined}
                icon={<Play className="w-3.5 h-3.5" />}
                onClick={onStart}
              >
                Iniciar busca
              </Button>
            </div>
          )}
        </div>
      </div>
    </Panel>
  );
}
