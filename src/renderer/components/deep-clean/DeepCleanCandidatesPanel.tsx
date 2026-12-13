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
import { formatBytes } from '@renderer/lib/format';
import { CATEGORY_LABELS, PAGE_SIZE, RISK_META } from './deep-clean-ui-constants';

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
  const rMeta = RISK_META[c.risk];
  const isProtected = c.risk === 'protected';
  return (
    <div className="p-2.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] flex items-start justify-between gap-3">
      <div className="flex items-start gap-2.5 min-w-0 flex-1">
        <button
          type="button"
          disabled={isProtected}
          aria-label={`Selecionar ${c.fileName}`}
          onClick={() => onToggle(c)}
          className="mt-0.5 cursor-pointer text-[var(--text-secondary)] hover:text-[var(--accent)] disabled:opacity-35 shrink-0"
        >
          {selected ? <CheckSquare className="w-3.5 h-3.5 text-[var(--accent)]" /> : <Square className="w-3.5 h-3.5" />}
        </button>
        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-medium text-[var(--text-primary)] break-all">{c.fileName}</span>
            <span
              className="text-[10.5px] px-1.5 py-0.5 rounded bg-[var(--bg-surface)]"
              style={{ color: rMeta.color }}
            >
              {rMeta.label}
            </span>
            {showCategoryBadge && (
              <span className="text-[10.5px] text-[var(--text-muted)]">{CATEGORY_LABELS[c.category]}</span>
            )}
            <span className="text-[10.5px] mono-num text-[var(--text-muted)]">{c.ruleId}</span>
            {c.isHardLinkDuplicate && (
              <span className="text-[10px] text-[var(--warn)]">Hard link (0 B adicionais)</span>
            )}
          </div>
          <div className="text-[11px] mono-num text-[var(--text-muted)] break-all">{c.relativePath}</div>
          <div className="text-[11px] text-[var(--text-secondary)]">{c.reason}</div>
        </div>
      </div>

      <div className="text-right shrink-0 mono-num">
        <div className="font-semibold">{formatBytes(c.estimatedReclaimableBytes)}</div>
        {c.logicalBytes !== c.estimatedReclaimableBytes && (
          <div className="text-[10.5px] text-[var(--text-muted)]">lógico: {formatBytes(c.logicalBytes)}</div>
        )}
      </div>
    </div>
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
    <div className="card p-4 space-y-3 text-xs">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div className="flex items-center gap-2 flex-wrap">
          <input
            type="text"
            value={search}
            onChange={(e) => onChangeSearch(e.target.value)}
            placeholder="Filtrar arquivo, caminho ou regra…"
            className="px-3 py-1.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] outline-none focus:border-[var(--accent)] w-56"
          />

          <div className="relative">
            <button
              type="button"
              aria-expanded={showCategoriesMenu}
              onClick={onToggleCategoriesMenu}
              className="cs-focus-ring inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] cursor-pointer"
              style={{
                borderColor: selectedCategories.size > 0 ? 'var(--accent)' : 'var(--border-subtle)',
                color: selectedCategories.size > 0 ? 'var(--accent-text)' : 'var(--text-primary)'
              }}
            >
              <Filter className="w-3.5 h-3.5" />
              <span>
                Categorias
                {selectedCategories.size === 0 ? ' (Todas)' : ` (${selectedCategories.size})`}
              </span>
              <ChevronDown className="w-3.5 h-3.5" />
            </button>

            {showCategoriesMenu && (
              <div className="absolute left-0 mt-1.5 z-30 w-96 max-w-[92vw] rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-xl p-3 space-y-2">
                <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-[var(--border-subtle)]">
                  <button
                    type="button"
                    onClick={onResetCategories}
                    className="cs-focus-ring inline-flex items-center gap-1.5 text-[11px] font-medium cursor-pointer"
                    style={{ color: selectedCategories.size === 0 ? 'var(--accent)' : 'var(--text-primary)' }}
                  >
                    {selectedCategories.size === 0 ? (
                      <CheckSquare className="w-3.5 h-3.5 text-[var(--accent)]" />
                    ) : (
                      <Square className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
                    )}
                    Todas ({session.matchedCandidates})
                  </button>
                  <button
                    type="button"
                    onClick={onCloseCategoriesMenu}
                    className="text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    Fechar
                  </button>
                </div>

                <div className="text-[10.5px] text-[var(--text-muted)]">
                  Marcar categorias filtra apenas a visualização. Use &quot;Selecionar seguros&quot; para adicionar
                  itens elegíveis da categoria à seleção.
                </div>

                <div className="max-h-64 overflow-y-auto space-y-1 pr-0.5">
                  {session.categories.map((cat) => {
                    const isFiltered = selectedCategories.has(cat.category);
                    return (
                      <div
                        key={cat.category}
                        className="flex items-center justify-between gap-2 p-1.5 rounded-lg hover:bg-[var(--bg-elevated)]"
                      >
                        <button
                          type="button"
                          onClick={() => onToggleCategoryFilter(cat.category)}
                          className="cs-focus-ring flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer"
                        >
                          {isFiltered ? (
                            <CheckSquare className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
                          ) : (
                            <Square className="w-3.5 h-3.5 text-[var(--text-secondary)] shrink-0" />
                          )}
                          <div className="min-w-0 flex-1">
                            <div className="font-medium text-[var(--text-primary)] truncate">
                              {CATEGORY_LABELS[cat.category]}
                            </div>
                            <div className="text-[10.5px] mono-num text-[var(--text-muted)]">
                              {cat.candidateCount} item(ns) • {formatBytes(cat.estimatedReclaimableBytes)}
                            </div>
                          </div>
                        </button>
                        <button
                          type="button"
                          disabled={selectingBulk || cat.candidateCount === 0}
                          title="Adiciona somente itens seguros e elegíveis desta categoria à seleção"
                          onClick={() => onSelectCategorySafe(cat.category)}
                          className="cs-focus-ring shrink-0 px-2 py-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:border-[var(--accent)] text-[10.5px] text-[var(--text-secondary)] hover:text-[var(--accent)] cursor-pointer disabled:opacity-40"
                        >
                          Selecionar seguros
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          <select
            aria-label="Filtrar por risco"
            value={riskFilter}
            onChange={(e) => onChangeRiskFilter(e.target.value as 'all' | DeepCleanRisk)}
            className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)]"
          >
            <option value="all">Todos os riscos</option>
            <option value="safe">Seguro</option>
            <option value="moderate">Moderado</option>
            <option value="advanced">Avançado</option>
          </select>

          <div className="inline-flex items-center gap-1">
            <select
              aria-label="Organizar por"
              value={sortBy}
              onChange={(e) => onChangeSortBy(e.target.value as DeepCleanSortField)}
              className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)]"
            >
              <option value="size">Organizar: Tamanho</option>
              <option value="name">Organizar: Nome</option>
              <option value="mtime">Organizar: Data de modificação</option>
              <option value="type">Organizar: Tipo</option>
            </select>
            <button
              type="button"
              aria-label={sortDirection === 'asc' ? 'Ordem crescente' : 'Ordem decrescente'}
              title={sortDirection === 'asc' ? 'Crescente (clique para alternar)' : 'Decrescente (clique para alternar)'}
              onClick={onToggleSortDirection}
              className="cs-focus-ring inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] cursor-pointer text-[11px]"
            >
              {sortDirection === 'asc' ? (
                <>
                  <ArrowUp className="w-3.5 h-3.5 text-[var(--accent)]" />
                  Crescente
                </>
              ) : (
                <>
                  <ArrowDown className="w-3.5 h-3.5 text-[var(--accent)]" />
                  Decrescente
                </>
              )}
            </button>
          </div>

          <button
            type="button"
            onClick={onToggleGroupByCategory}
            className="cs-focus-ring inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border bg-[var(--bg-elevated)] cursor-pointer"
            style={{
              borderColor: groupByCategory ? 'var(--accent)' : 'var(--border-subtle)',
              color: groupByCategory ? 'var(--accent-text)' : 'var(--text-secondary)'
            }}
          >
            <Layers className="w-3.5 h-3.5" />
            Agrupar
          </button>

          <span className="text-[var(--text-muted)] mono-num">{page?.total ?? 0} exibido(s)</span>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            disabled={selectingBulk || session.matchedCandidates === 0 || Boolean(execReport?.running)}
            title="Seleciona somente itens seguros e elegíveis do resultado atual. Itens moderados e avançados exigem seleção explícita."
            onClick={onSelectAllEligibleSafe}
            className="cs-focus-ring px-3 py-1.5 rounded-lg text-xs border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] disabled:opacity-40 cursor-pointer"
          >
            {selectingBulk ? 'Selecionando…' : 'Selecionar todos elegíveis'}
          </button>

          <button
            type="button"
            disabled={selectedCandidateIds.size === 0 || Boolean(execReport?.running)}
            title="Desmarca todos os itens da sessão, inclusive os ocultos por filtros"
            onClick={onClearSelection}
            className="cs-focus-ring px-3 py-1.5 rounded-lg text-xs border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] disabled:opacity-40 cursor-pointer"
          >
            Limpar seleção ({selectedCandidateIds.size})
          </button>

          <button
            type="button"
            disabled={selectedCandidateIds.size === 0 || Boolean(execReport?.running) || volumesChangedSinceScan}
            onClick={onCreatePlan}
            className="cs-focus-ring inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-medium cursor-pointer disabled:opacity-40"
            style={{
              backgroundColor:
                selectedCandidateIds.size > 0 && !volumesChangedSinceScan ? 'var(--accent)' : 'var(--bg-elevated)',
              color:
                selectedCandidateIds.size > 0 && !volumesChangedSinceScan ? '#061210' : 'var(--text-muted)'
            }}
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            Revisar plano ({selectedCandidateIds.size})
          </button>

          {page && page.total > PAGE_SIZE && (
            <div className="flex items-center gap-1.5 mono-num text-[11px]">
              <button
                type="button"
                disabled={offset === 0}
                onClick={() => onChangeOffset(Math.max(0, offset - PAGE_SIZE))}
                className="cs-focus-ring p-1 rounded border border-[var(--border-subtle)] disabled:opacity-35 cursor-pointer"
                aria-label="Página anterior"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <span>
                {offset + 1}–{Math.min(offset + PAGE_SIZE, page.total)} de {page.total}
              </span>
              <button
                type="button"
                disabled={offset + PAGE_SIZE >= page.total}
                onClick={() => onChangeOffset(offset + PAGE_SIZE)}
                className="cs-focus-ring p-1 rounded border border-[var(--border-subtle)] disabled:opacity-35 cursor-pointer"
                aria-label="Próxima página"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="flex items-center justify-between flex-wrap gap-2 px-3 py-2 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[11px]">
        <div className="text-[var(--text-secondary)]">
          {selectedCandidateIds.size > 0 && selectionSummary ? (
            <span className="mono-num">
              <strong className="text-[var(--text-primary)]">
                {selectionSummary.selectedCount} item(ns) selecionado(s)
              </strong>{' '}
              • estimativa:{' '}
              <strong className="text-[var(--accent)]">
                {formatBytes(selectionSummary.selectedEstimatedReclaimableBytes)}
              </strong>
              {selectionSummary.byRisk.moderate > 0 && (
                <span className="ml-2 text-[var(--warn)]">({selectionSummary.byRisk.moderate} moderado(s))</span>
              )}
              {selectionSummary.byRisk.advanced > 0 && (
                <span className="ml-2 text-[var(--danger)]">({selectionSummary.byRisk.advanced} avançado(s))</span>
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
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span>
              {selectionSummary.hiddenSelectedCount} item(ns) selecionado(s) oculto(s) pelos filtros atuais
            </span>
            <button type="button" onClick={onResetAllFilters} className="underline cursor-pointer hover:opacity-80">
              Mostrar todos
            </button>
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
                <div
                  key={catId}
                  className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/40 overflow-hidden"
                >
                  <button
                    type="button"
                    onClick={() => onToggleGroupCollapse(catId)}
                    className="w-full px-3 py-2 flex items-center justify-between gap-2 bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] cursor-pointer text-left"
                  >
                    <div className="flex items-center gap-2">
                      {collapsed ? (
                        <ChevronRight className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                      )}
                      <span className="font-semibold text-[var(--text-primary)]">{CATEGORY_LABELS[catId]}</span>
                      <span className="text-[11px] mono-num text-[var(--text-muted)]">
                        ({items.length} na página
                        {selectedInGroup > 0 ? ` • ${selectedInGroup} selecionado(s)` : ''})
                      </span>
                    </div>
                    <span className="text-[11px] mono-num text-[var(--text-secondary)]">
                      {formatBytes(items.reduce((acc, i) => acc + i.estimatedReclaimableBytes, 0))}
                    </span>
                  </button>

                  {!collapsed && (
                    <div className="p-2 space-y-1.5">
                      {items.map((c) => (
                        <CandidateRow
                          key={c.candidateId}
                          candidate={c}
                          selected={selectedCandidateIds.has(c.candidateId)}
                          showCategoryBadge={false}
                          onToggle={onToggleCandidate}
                        />
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <div className="space-y-1.5">
            {page.items.map((c) => (
              <CandidateRow
                key={c.candidateId}
                candidate={c}
                selected={selectedCandidateIds.has(c.candidateId)}
                showCategoryBadge={true}
                onToggle={onToggleCandidate}
              />
            ))}
          </div>
        )
      ) : (
        <div className="py-6 text-center text-[var(--text-muted)]">
          Nenhum candidato correspondente aos filtros atuais.
        </div>
      )}
    </div>
  );
}
