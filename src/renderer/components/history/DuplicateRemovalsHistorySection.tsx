import { useState } from 'react';
import { AlertTriangle, Copy, Loader2, RotateCcw } from 'lucide-react';
import type {
  DuplicateRemovalBatchRecord,
  DuplicateRemovalBatchSummary,
  DuplicateRemovalItemRecord
} from '@shared/types/duplicates';
import { Button, ConfirmDialog, List, ListRow } from '@renderer/components/ui';
import { formatBytes, formatDateTime } from '@renderer/lib/format';
import { useAppStore } from '@renderer/stores/useAppStore';
import { pluralPt } from '@shared/lib/plural-pt';

export function DuplicateRemovalsHistorySection({
  batches,
  onlyActive,
  onReloadAll,
  onStatus,
  onError
}: {
  batches: DuplicateRemovalBatchSummary[];
  onlyActive: boolean;
  onReloadAll: () => Promise<void>;
  onStatus: (msg: string) => void;
  onError: (msg: string) => void;
}) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [openRecord, setOpenRecord] = useState<DuplicateRemovalBatchRecord | null>(null);
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [restoringItemId, setRestoringItemId] = useState<string | null>(null);
  const [conflictPrompt, setConflictPrompt] = useState<{
    batchId: string;
    item: DuplicateRemovalItemRecord;
    message: string;
  } | null>(null);

  const visibleBatches = onlyActive
    ? batches.filter((b) => b.restoredCount < b.itemCount)
    : batches;

  const toggleOpen = async (id: string) => {
    if (openId === id) {
      setOpenId(null);
      setOpenRecord(null);
      return;
    }
    const api = window.coreshift.duplicates;
    if (!api?.getRemoval) return;
    setOpenId(id);
    setLoadingId(id);
    try {
      const rec = await api.getRemoval(id);
      setOpenRecord(rec);
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoadingId(null);
    }
  };

  const handleRestoreItem = async (batchId: string, item: DuplicateRemovalItemRecord, overwrite = false) => {
    const api = window.coreshift.duplicates;
    if (!api?.restoreRemovalItem) return;
    setRestoringItemId(item.id);
    try {
      const res = await api.restoreRemovalItem({
        batchId,
        itemId: item.id,
        overwrite,
        confirmed: true
      });
      if (res.conflict && !overwrite) {
        setConflictPrompt({ batchId, item, message: res.message });
        return;
      }
      if (!res.restored) {
        onError(res.message);
        return;
      }
      setConflictPrompt(null);
      onStatus(`Arquivo "${item.fileName}" restaurado para ${item.originalPath}.`);
      await onReloadAll();
      const refreshed = await api.getRemoval(batchId);
      setOpenRecord(refreshed);
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
    } finally {
      setRestoringItemId(null);
    }
  };

  const openDuplicatesTab = () => useAppStore.getState().setRoute('duplicates');

  if (visibleBatches.length === 0) {
    return (
      <div className="flex items-center justify-between flex-wrap gap-2 text-[12.5px] text-[var(--text-muted)] px-1 py-2">
        <span>Nenhuma remoção de arquivos duplicados registrada{onlyActive ? ' com itens pendentes' : ''}.</span>
        <Button size="sm" variant="secondary" icon={<Copy className="w-3.5 h-3.5" />} onClick={openDuplicatesTab}>
          Abrir Arquivos duplicados
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex justify-end">
        <Button size="sm" variant="secondary" icon={<Copy className="w-3.5 h-3.5" />} onClick={openDuplicatesTab}>
          Abrir Arquivos duplicados
        </Button>
      </div>
      <List ariaLabel="Registros de remoção de arquivos duplicados">
        {visibleBatches.map((b) => {
          const isOpen = openId === b.id;
          const modeBadge = b.mode === 'quarantine' ? 'Quarentena' : 'Lixeira';
          return (
            <ListRow
              key={b.id}
              selected={isOpen}
              className="flex-col items-stretch gap-3 py-3 text-[12.5px]"
              data-duplicate-removal-id={b.id}
            >
              <div className="flex items-center justify-between flex-wrap gap-3">
                <div className="min-w-0 space-y-0.5 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-semibold text-[var(--text-primary)]">{b.label}</span>
                    <span className="px-2 py-0.5 rounded-[var(--radius-control)] text-[11px] font-medium bg-[var(--accent-soft)] text-[var(--accent)]">
                      Duplicados · {modeBadge}
                    </span>
                    <span
                      title={`SHA-256: ${b.sha256}`}
                      className={`px-2 py-0.5 rounded-[var(--radius-control)] text-[11px] font-medium ${
                        b.integrityOk
                          ? 'bg-[var(--risk-safe-bg)] text-[var(--risk-safe)]'
                          : 'bg-[var(--risk-experimental-bg)] text-[var(--risk-experimental)]'
                      }`}
                    >
                      {b.integrityOk ? 'Íntegro' : 'Integridade inválida'}
                    </span>
                    <span className="tabular-nums text-[12px] text-[var(--text-secondary)]">
                      {pluralPt(b.itemCount, 'arquivo', 'arquivos')} ·{' '}
                      {b.mode === 'quarantine'
                        ? 'Espaço a liberar após esvaziar a quarentena'
                        : 'Espaço a liberar após esvaziar a Lixeira'}
                      : {formatBytes(b.freedBytes)}
                      {b.restoredCount > 0 ? ` · ${pluralPt(b.restoredCount, 'restaurado', 'restaurados')}` : ''}
                    </span>
                  </div>
                  <div className="text-[12px] tabular-nums text-[var(--text-muted)]">
                    {formatDateTime(b.createdAt)}
                  </div>
                </div>

                <Button
                  size="sm"
                  variant="secondary"
                  loading={loadingId === b.id}
                  onClick={() => void toggleOpen(b.id)}
                >
                  Ver itens
                </Button>
              </div>

              {isOpen && (
                <div className="rounded-[var(--radius-control)] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3">
                  {loadingId === b.id ? (
                    <div className="flex items-center gap-2 text-[12px] text-[var(--text-secondary)] py-2">
                      <Loader2 className="w-4 h-4 animate-spin text-[var(--accent)]" aria-hidden="true" />
                      Carregando arquivos removidos…
                    </div>
                  ) : openRecord?.id === b.id ? (
                    <List ariaLabel="Arquivos do lote de duplicados" className="border-0">
                      {openRecord.payload.items.map((item) => (
                        <ListRow
                          key={item.id}
                          className="items-start justify-between gap-3 py-2 px-3 text-[12px]"
                        >
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-semibold text-[var(--text-primary)]">{item.fileName}</span>
                              <span className="text-[11px] mono-num text-[var(--text-secondary)]">
                                {formatBytes(item.sizeBytes)}
                              </span>
                              {item.restoredAt !== null && (
                                <span className="px-2 py-0.5 rounded-[var(--radius-control)] text-[11px] font-medium bg-[var(--risk-safe-bg)] text-[var(--risk-safe)]">
                                  Restaurado em {formatDateTime(item.restoredAt)}
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] mono-num text-[var(--text-muted)] break-all">
                              Caminho original: {item.originalPath}
                            </div>
                            {item.mode === 'trash' && (
                              <div className="text-[11px] text-[var(--warn)]">
                                Restaurar pela Lixeira do Windows
                              </div>
                            )}
                          </div>

                          {item.mode === 'quarantine' && item.restoredAt === null && b.integrityOk && (
                            <Button
                              size="sm"
                              variant="secondary"
                              loading={restoringItemId === item.id}
                              icon={<RotateCcw className="w-3 h-3" />}
                              onClick={() => void handleRestoreItem(b.id, item, false)}
                            >
                              Restaurar
                            </Button>
                          )}
                        </ListRow>
                      ))}
                    </List>
                  ) : (
                    <div className="text-[12px] text-[var(--danger)] inline-flex items-center gap-1.5">
                      <AlertTriangle className="w-4 h-4" aria-hidden="true" />
                      Não foi possível carregar os itens deste registro.
                    </div>
                  )}
                </div>
              )}
            </ListRow>
          );
        })}
      </List>

      <ConfirmDialog
        open={conflictPrompt !== null}
        title="Arquivo já existe no caminho original"
        description={conflictPrompt?.message}
        confirmLabel="Sobrescrever e restaurar"
        confirmVariant="danger"
        confirmLoading={restoringItemId !== null}
        onCancel={() => setConflictPrompt(null)}
        onConfirm={() => {
          if (conflictPrompt) {
            void handleRestoreItem(conflictPrompt.batchId, conflictPrompt.item, true);
          }
        }}
      >
        {conflictPrompt && (
          <div className="text-[12px] mono-num text-[var(--text-secondary)] break-all">
            {conflictPrompt.item.originalPath}
          </div>
        )}
      </ConfirmDialog>
    </div>
  );
}
