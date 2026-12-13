import { FolderOpen, Trash2 } from 'lucide-react';
import type { DriverBackupRecord } from '@shared/types/drivers-center';

interface DriversBackupsPanelProps {
  backups: readonly DriverBackupRecord[];
  confirmRemoveBackupId: string | null;
  onRequestRemove: (backupId: string | null) => void;
  onOpenBackup: (backupId: string) => void;
  onConfirmRemove: (backupId: string, confirmOriginal: boolean) => void;
}

export function DriversBackupsPanel({
  backups,
  confirmRemoveBackupId,
  onRequestRemove,
  onOpenBackup,
  onConfirmRemove
}: DriversBackupsPanelProps) {
  return (
    <div className="card p-4 space-y-2.5 text-xs border-[var(--accent)]/40">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div className="font-semibold text-sm flex items-center gap-2">
          <FolderOpen className="w-4 h-4 text-[var(--accent)]" />
          Backups persistentes de drivers ({backups.length})
        </div>
        <span className="text-[11px] text-[var(--text-muted)]">
          Armazenados fora de %TEMP% (protegidos contra a Limpeza). A retenção automática preserva sempre o primeiro (Original) e o último backup de cada dispositivo.
        </span>
      </div>
      {backups.length === 0 ? (
        <div className="text-[var(--text-muted)] py-2">Nenhum backup de driver exportado até o momento.</div>
      ) : (
        <div className="space-y-1.5 max-h-60 overflow-y-auto pr-1">
          {backups.map((b) => (
            <div
              key={b.backupId}
              className="p-2.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] flex items-center justify-between gap-3 flex-wrap"
            >
              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-medium text-[var(--text-primary)]">{b.deviceName}</span>
                  <span className="text-[10.5px] mono-num text-[var(--text-muted)]">{b.infName}</span>
                  {b.isOriginal && (
                    <span
                      className="px-1.5 py-0.5 rounded bg-[var(--accent-soft)] text-[var(--accent-text)] border border-[var(--accent-border)] text-[10px] font-medium"
                      title={
                        b.originalInferenceNote ??
                        'Primeiro backup exportado para este dispositivo (preservado pela retenção automática).'
                      }
                    >
                      {b.originalInferred ? 'Original (legado)' : 'Original'}
                    </span>
                  )}
                  {b.isLatest && !b.isOriginal && (
                    <span className="px-1.5 py-0.5 rounded bg-[var(--bg-surface)] text-[var(--text-secondary)] text-[10px]">
                      Mais recente
                    </span>
                  )}
                  {b.isOnlyRecoveryPoint && (
                    <span className="px-1.5 py-0.5 rounded bg-[var(--bg-surface)] text-[var(--warn)] text-[10px]">
                      Único ponto de recuperação
                    </span>
                  )}
                </div>
                {b.originalInferenceNote && (
                  <div className="text-[10.5px] text-[var(--text-secondary)]">{b.originalInferenceNote}</div>
                )}
                <div className="text-[10.5px] mono-num text-[var(--text-muted)] break-all">{b.backupPath}</div>
              </div>
              <div className="flex flex-col items-end gap-1.5 shrink-0">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => onOpenBackup(b.backupId)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--accent)] cursor-pointer"
                  >
                    <FolderOpen className="w-3 h-3" />
                    Abrir pasta
                  </button>
                  {confirmRemoveBackupId === b.backupId ? (
                    <>
                      <button
                        type="button"
                        onClick={() => onConfirmRemove(b.backupId, b.isOriginal)}
                        className="px-2.5 py-1 rounded-lg bg-[var(--danger)] text-white font-medium cursor-pointer"
                      >
                        {b.isOriginal ? 'Confirmar remoção do Original' : 'Confirmar remoção'}
                      </button>
                      <button
                        type="button"
                        onClick={() => onRequestRemove(null)}
                        className="px-2 py-1 rounded-lg border border-[var(--border-subtle)] cursor-pointer"
                      >
                        Cancelar
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onRequestRemove(b.backupId)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--danger)] text-[var(--danger)] cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                      Remover
                    </button>
                  )}
                </div>
                {confirmRemoveBackupId === b.backupId && b.isOriginal && (
                  <div className="text-[10.5px] text-[var(--warn)] max-w-md text-right">
                    Atenção: este é o backup Original (primeiro driver exportado para este dispositivo). Ele nunca é apagado automaticamente e costuma ser o ponto de recuperação mais valioso.
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
