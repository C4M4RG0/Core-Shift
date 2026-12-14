import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CheckSquare,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Filter,
  Layers,
  ShieldCheck,
  Square
} from 'lucide-react';
import type {
  DeepCleanCandidate,
  DeepCleanCategoryId,
  DeepCleanExecutionReport,
  DeepCleanRisk,
  DeepCleanScanPageResult,
  DeepCleanScanSession,
  DeepCleanSelectionSummary,
  DeepCleanSortDirection,
  DeepCleanSortField
} from '@shared/types/deep-clean';
import {
  Button,
  Checkbox,
  EmptyState,
  List,
  ListRow,
  Panel,
  RiskMeter,
  Select,
  TextField
} from '@renderer/components/ui';
import { pluralPt } from '@shared/lib/plural-pt';
import { formatBytes } from '@renderer/lib/format';
import { CATEGORY_LABELS, PAGE_SIZE } from './deep-clean-ui-constants';

const RISK_FILTER_OPTIONS = [
  { value: 'all', label: 'Todos os riscos' },
  { value: 'safe', label: 'Seguro' },
  { value: 'moderate', label: 'Moderado' },
  { value: 'advanced', label: 'Avançado' }
];

const SORT_OPTIONS = [
  { value: 'size', label: 'Tamanho' },
  { value: 'name', label: 'Nome' },
  { value: 'mtime', label: 'Data de modificação' },
  { value: 'type', label: 'Tipo' }
];

interface DeepCleanCandidatesPanelProps {
  session: DeepCleanScanSession;
  page: DeepCleanScanPageResult | null;
  execReport: DeepCleanExecutionReport | null;
  search: string;
  selectedCategories: ReadonlySet<DeepCleanCategoryId>;
  showCategoriesMenu: boolean;
  riskFilter: 'all' | DeepCleanRisk;
  sortBy: DeepCleanSortField;
  sortDirection: DeepCleanSortDirection;
  groupByCategory: boolean;
  collapsedGroups: ReadonlySet<DeepCleanCategoryId>;
  groupedPageItems: ReadonlyArray<[DeepCleanCategoryId, DeepCleanCandidate[]]> | null;
  offset: number;
  selectedCandidateIds: ReadonlySet<string>;
  selectionSummary: DeepCleanSelectionSummary | null;
  selectingBulk: boolean;
  volumesChangedSinceScan: boolean;
  onChangeSearch: (value: string) => void;
  onToggleCategoriesMenu: () => void;
  onCloseCategoriesMenu: () => void;
  onResetCategories: () => void;
  onToggleCategoryFilter: (cat: DeepCleanCategoryId) => void;
  onSelectCategorySafe: (cat: DeepCleanCategoryId) => void;
  onChangeRiskFilter: (risk: 'all' | DeepCleanRisk) => void;
  onChangeSortBy: (field: DeepCleanSortField) => void;
  onToggleSortDirection: () => void;
  onToggleGroupByCategory: () => void;
  onToggleGroupCollapse: (cat: DeepCleanCategoryId) => void;
  onSelectAllEligibleSafe: () => void;
  onClearSelection: () => void;
  onCreatePlan: () => void;
  onChangeOffset: (next: number) => void;
  onResetAllFilters: () => void;
  onToggleCandidate: (candidate: DeepCleanCandidate) => void;
}

function CandidateRow({
  candidate: c,
  selected,
  showCategoryBadge,
  onToggle
}: {
  candidate: DeepCleanCandidate;
  selected: boolean;
  showCategoryBadge: boolean;
  onToggle: (c: DeepCleanCandidate) => void;
}) {
  const isProtected = c.risk === 'protected';
  return (
    <ListRow selected={selected} className="items-start py-2.5 px-3 gap-3">
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex items-start gap-2 flex-wrap">
          <Checkbox
            label={c.fileName}
            checked={selected}
            disabled={isProtected}
            onChange={() => onToggle(c)}
          />
          <div className="flex items-center gap-2 flex-wrap pl-6 sm:pl-0">
            {c.risk === 'protected' ? (
              <span className="text-[11px] px-1.5 py-0.5 rounded-[var(--radius-control)] bg-[var(--bg-elevated)] text-[var(--accent)]">
                Protegido
              </span>
            ) : (
              <RiskMeter level={c.risk} />
            )}
            {showCategoryBadge && (
              <span className="text-[11px] text-[var(--text-muted)]">{CATEGORY_LABELS[c.category]}</span>
            )}
            <span className="text-[11px] mono-num text-[var(--text-muted)]">{c.ruleId}</span>
            {c.isHardLinkDuplicate && (
              <span className="text-[11px] text-[var(--warn)]">Hard link (0 B adicionais)</span>
            )}
          </div>
        </div>
        <div className="pl-6 text-[11px] mono-num text-[var(--text-muted)] break-all">{c.relativePath}</div>
        <div className="pl-6 text-[11px] text-[var(--text-secondary)]">{c.reason}</div>
      </div>

      <div className="text-right shrink-0 mono-num">
        <div className="text-[12.5px] font-semibold text-[var(--text-primary)]">
          {formatBytes(c.estimatedReclaimableBytes)}
        </div>
        {c.logicalBytes !== c.estimatedReclaimableBytes && (
          <div className="text-[11px] text-[var(--text-muted)]">lógico: {formatBytes(c.logicalBytes)}</div>
        )}
      </div>
    </ListRow>
  );
}

export function DeepCleanCandidatesPanel({
  session,
  page,
  execReport,
  search,
  selectedCategories,
  showCategoriesMenu,
  riskFilter,
  sortBy,
  sortDirection,
  groupByCategory,
  collapsedGroups,
  groupedPageItems,
  offset,
  selectedCandidateIds,
  selectionSummary,
  selectingBulk,
  volumesChangedSinceScan,
  onChangeSearch,
  onToggleCategoriesMenu,
  onCloseCategoriesMenu,
  onResetCategories,
  onToggleCategoryFilter,
  onSelectCategorySafe,
  onChangeRiskFilter,
  onChangeSortBy,
  onToggleSortDirection,
  onToggleGroupByCategory,
  onToggleGroupCollapse,
  onSelectAllEligibleSafe,
  onClearSelection,
  onCreatePlan,
  onChangeOffset,
  onResetAllFilters,
  onToggleCandidate
}: DeepCleanCandidatesPanelProps) {
  return (
    <Panel className="space-y-3 text-[12.5px]">
      <div className="flex items-end justify-between flex-wrap gap-2">
        <div className="flex items-end gap-2 flex-wrap">
          <TextField
            label="Filtrar candidatos"
            value={search}
            onChange={(e) => onChangeSearch(e.target.value)}
            placeholder="Arquivo, caminho ou regra…"
            className="w-56"
          />

          <div className="relative">
            <Button
              size="sm"
              variant={selectedCategories.size > 0 ? 'secondary' : 'ghost'}
              aria-expanded={showCategoriesMenu}
              onClick={onToggleCategoriesMenu}
              icon={<Filter className="w-3.5 h-3.5" />}
              className={`border ${
                selectedCategories.size > 0
                  ? 'border-[var(--accent-border)] text-[var(--accent)]'
                  : 'border-[var(--border-subtle)]'
              }`}
            >
              Categorias{selectedCategories.size === 0 ? ' (Todas)' : ` (${selectedCategories.size})`}
            </Button>

            {showCategoriesMenu && (
              <div className="absolute left-0 mt-1.5 z-30 w-96 max-w-[92vw] rounded-[var(--radius-container)] bg-[var(--bg-surface)] border border-[var(--border-strong)] p-3 space-y-2">
                <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-[var(--border-subtle)]">
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={onResetCategories}
                    icon={
                      selectedCategories.size === 0 ? (
                        <CheckSquare className="w-3.5 h-3.5 text-[var(--accent)]" />
                      ) : (
                        <Square className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
                      )
                    }
                  >
                    Todas ({session.matchedCandidates})
                  </Button>
                  <Button size="sm" variant="ghost" onClick={onCloseCategoriesMenu}>
                    Fechar
                  </Button>
                </div>

                <div className="text-[11px] text-[var(--text-muted)]">
                  Marcar categorias filtra apenas a visualização. Use &quot;Selecionar seguros&quot; para adicionar
                  itens elegíveis da categoria à seleção.
                </div>

                <div className="max-h-64 overflow-y-auto space-y-1 pr-0.5">
                  {session.categories.map((cat) => {
                    const isFiltered = selectedCategories.has(cat.category);
                    return (
                      <div
                        key={cat.category}
                        className="flex items-center justify-between gap-2 p-1.5 rounded-[var(--radius-control)] hover:bg-[var(--bg-elevated)]"
                      >
                        <Checkbox
                          label={CATEGORY_LABELS[cat.category]}
                          description={`${pluralPt(cat.candidateCount, 'item', 'itens')} • ${formatBytes(
                            cat.estimatedReclaimableBytes
                          )}`}
                          checked={isFiltered}
                          onChange={() => onToggleCategoryFilter(cat.category)}
                        />
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={selectingBulk || cat.candidateCount === 0}
                          onClick={() => onSelectCategorySafe(cat.category)}
                        >
                          Selecionar seguros
                        </Button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          <Select
            label="Risco"
            value={riskFilter}
            onChange={(e) => onChangeRiskFilter(e.target.value as 'all' | DeepCleanRisk)}
            options={RISK_FILTER_OPTIONS}
          />

          <div className="inline-flex items-end gap-1">
            <Select
              label="Organizar por"
              value={sortBy}
              onChange={(e) => onChangeSortBy(e.target.value as DeepCleanSortField)}
              options={SORT_OPTIONS}
            />
            <Button
              size="sm"
              variant="secondary"
              aria-label={sortDirection === 'asc' ? 'Ordem crescente' : 'Ordem decrescente'}
              icon={
                sortDirection === 'asc' ? (
                  <ArrowUp className="w-3.5 h-3.5 text-[var(--accent)]" />
                ) : (
                  <ArrowDown className="w-3.5 h-3.5 text-[var(--accent)]" />
                )
              }
              onClick={onToggleSortDirection}
            >
              {sortDirection === 'asc' ? 'Crescente' : 'Decrescente'}
            </Button>
          </div>

          <Button
            size="sm"
            variant={groupByCategory ? 'secondary' : 'ghost'}
            aria-pressed={groupByCategory}
            icon={<Layers className="w-3.5 h-3.5" />}
            onClick={onToggleGroupByCategory}
            className={`border ${
              groupByCategory ? 'border-[var(--accent-border)] text-[var(--accent)]' : 'border-[var(--border-subtle)]'
            }`}
          >
            Agrupar
          </Button>

          <span className="text-[11px] text-[var(--text-muted)] mono-num pb-1.5">
            {pluralPt(page?.total ?? 0, 'exibido', 'exibidos')}
          </span>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <Button
            size="sm"
            variant="secondary"
            loading={selectingBulk}
            disabled={session.matchedCandidates === 0 || Boolean(execReport?.running)}
            onClick={onSelectAllEligibleSafe}
          >
            {selectingBulk ? 'Selecionando…' : 'Selecionar todos elegíveis'}
          </Button>

          <Button
            size="sm"
            variant="secondary"
            disabled={selectedCandidateIds.size === 0 || Boolean(execReport?.running)}
            onClick={onClearSelection}
          >
            Limpar seleção ({selectedCandidateIds.size})
          </Button>

          <Button
            size="sm"
            variant="primary"
            disabled={selectedCandidateIds.size === 0 || Boolean(execReport?.running) || volumesChangedSinceScan}
            icon={<ShieldCheck className="w-3.5 h-3.5" />}
            onClick={onCreatePlan}
          >
            Revisar plano ({selectedCandidateIds.size})
          </Button>

          {page && page.total > PAGE_SIZE && (
            <div className="flex items-center gap-1.5 mono-num text-[11px]">
              <Button
                size="sm"
                variant="secondary"
                disabled={offset === 0}
                onClick={() => onChangeOffset(Math.max(0, offset - PAGE_SIZE))}
                aria-label="Página anterior"
                icon={<ChevronLeft className="w-3.5 h-3.5" />}
              >
                Anterior
              </Button>
              <span>
                {offset + 1}–{Math.min(offset + PAGE_SIZE, page.total)} de {page.total}
              </span>
              <Button
                size="sm"
                variant="secondary"
                disabled={offset + PAGE_SIZE >= page.total}
                onClick={() => onChangeOffset(offset + PAGE_SIZE)}
                aria-label="Próxima página"
                icon={<ChevronRight className="w-3.5 h-3.5" />}
              >
                Próxima
              </Button>
            </div>
          )}
        </div>
      </div>

      <div className="flex items-center justify-between flex-wrap gap-2 px-3 py-2 rounded-[var(--radius-control)] bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[11px]">
        <div className="text-[var(--text-secondary)]">
          {selectedCandidateIds.size > 0 && selectionSummary ? (
            <span className="mono-num">
              <strong className="text-[var(--text-primary)]">
                {pluralPt(selectionSummary.selectedCount, 'item selecionado', 'itens selecionados')}
              </strong>{' '}
              • estimativa:{' '}
              <strong className="text-[var(--accent)]">
                {formatBytes(selectionSummary.selectedEstimatedReclaimableBytes)}
              </strong>
              {selectionSummary.byRisk.moderate > 0 && (
                <span className="ml-2 text-[var(--warn)]">
                  ({pluralPt(selectionSummary.byRisk.moderate, 'moderado', 'moderados')})
                </span>
              )}
              {selectionSummary.byRisk.advanced > 0 && (
                <span className="ml-2 text-[var(--danger)]">
                  ({pluralPt(selectionSummary.byRisk.advanced, 'avançado', 'avançados')})
                </span>
              )}
            </span>
          ) : (
            <span>
              <strong>Selecionar todos elegíveis</strong> marca apenas itens <strong>Seguros</strong> do resultado
              atual. Itens <strong>Moderados</strong> e <strong>Avançados</strong> ficam disponíveis para seleção
              manual.
            </span>
          )}
        </div>

        {selectionSummary && selectionSummary.hiddenSelectedCount > 0 && (
          <div className="inline-flex items-center gap-2 text-[var(--warn)] font-medium">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>
              {pluralPt(
                selectionSummary.hiddenSelectedCount,
                'item selecionado oculto',
                'itens selecionados ocultos'
              )}{' '}
              pelos filtros atuais
            </span>
            <Button size="sm" variant="ghost" onClick={onResetAllFilters}>
              Mostrar todos
            </Button>
          </div>
        )}
      </div>

      {page && page.items.length > 0 ? (
        groupByCategory && groupedPageItems ? (
          <div className="space-y-2.5">
            {groupedPageItems.map(([catId, items]) => {
              const collapsed = collapsedGroups.has(catId);
              const selectedInGroup = items.filter((i) => selectedCandidateIds.has(i.candidateId)).length;
              return (
                <Panel key={catId} padded={false} className="overflow-hidden">
                  <div className="px-3 py-2 flex items-center justify-between gap-2 bg-[var(--bg-elevated)] border-b border-[var(--border-subtle)]">
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-expanded={!collapsed}
                      icon={
                        collapsed ? (
                          <ChevronRight className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                        )
                      }
                      onClick={() => onToggleGroupCollapse(catId)}
                    >
                      {CATEGORY_LABELS[catId]} ({items.length} na página
                      {selectedInGroup > 0 ? ` • ${pluralPt(selectedInGroup, 'selecionado', 'selecionados')}` : ''})
                    </Button>
                    <span className="text-[11px] mono-num text-[var(--text-secondary)]">
                      {formatBytes(items.reduce((acc, i) => acc + i.estimatedReclaimableBytes, 0))}
                    </span>
                  </div>

                  {!collapsed && (
                    <List ariaLabel={`Candidatos de ${CATEGORY_LABELS[catId]}`} className="border-0">
                      {items.map((c) => (
                        <CandidateRow
                          key={c.candidateId}
                          candidate={c}
                          selected={selectedCandidateIds.has(c.candidateId)}
                          showCategoryBadge={false}
                          onToggle={onToggleCandidate}
                        />
                      ))}
                    </List>
                  )}
                </Panel>
              );
            })}
          </div>
        ) : (
          <List ariaLabel="Candidatos de limpeza">
            {page.items.map((c) => (
              <CandidateRow
                key={c.candidateId}
                candidate={c}
                selected={selectedCandidateIds.has(c.candidateId)}
                showCategoryBadge={true}
                onToggle={onToggleCandidate}
              />
            ))}
          </List>
        )
      ) : (
        <EmptyState
          title="Nenhum candidato correspondente aos filtros atuais"
          description="Limpe os filtros ativos para visualizar todos os itens encontrados na varredura."
          actionLabel="Limpar filtros"
          onAction={onResetAllFilters}
        />
      )}
    </Panel>
  );
}
