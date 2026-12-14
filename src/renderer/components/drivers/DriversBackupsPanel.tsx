import { FolderOpen, Trash2 } from 'lucide-react';
import type { DriverBackupRecord } from '@shared/types/drivers-center';
import { Button, EmptyState, List, ListRow, Panel } from '@renderer/components/ui';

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
    <Panel
      title={`Backups persistentes de drivers (${backups.length})`}
      description="Armazenados fora de %TEMP% (protegidos contra a Limpeza). A retenção automática preserva sempre o primeiro (Original) e o último backup de cada dispositivo."
      className="border-[var(--accent-border)]"
      padded={false}
    >
      {backups.length === 0 ? (
        <div className="p-4">
          <EmptyState
            icon={<FolderOpen className="w-5 h-5" />}
            title="Nenhum backup de driver exportado até o momento"
            description="Quando uma instalação de driver exportar o pacote anterior, o backup aparecerá listado aqui."
          />
        </div>
      ) : (
        <div className="max-h-60 overflow-y-auto">
          <List ariaLabel="Backups persistentes de drivers" className="border-0">
            {backups.map((b) => (
              <ListRow key={b.backupId} className="flex-wrap gap-3 py-2.5 px-4 text-[12.5px]">
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-medium text-[var(--text-primary)]">{b.deviceName}</span>
                    <span className="text-[11px] mono-num text-[var(--text-muted)]">{b.infName}</span>
                    {b.isOriginal && (
                      <span
                        className="px-1.5 py-0.5 rounded-[var(--radius-control)] bg-[var(--accent-soft)] text-[var(--accent)] border border-[var(--accent-border)] text-[11px] font-medium"
                        title={
                          b.originalInferenceNote ??
                          'Primeiro backup exportado para este dispositivo (preservado pela retenção automática).'
                        }
                      >
                        {b.originalInferred ? 'Original (legado)' : 'Original'}
                      </span>
                    )}
                    {b.isLatest && !b.isOriginal && (
                      <span className="px-1.5 py-0.5 rounded-[var(--radius-control)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] text-[11px]">
                        Mais recente
                      </span>
                    )}
                    {b.isOnlyRecoveryPoint && (
                      <span className="px-1.5 py-0.5 rounded-[var(--radius-control)] bg-[var(--bg-elevated)] text-[var(--warn)] text-[11px]">
                        Único ponto de recuperação
                      </span>
                    )}
                  </div>
                  {b.originalInferenceNote && (
                    <div className="text-[11px] text-[var(--text-secondary)]">{b.originalInferenceNote}</div>
                  )}
                  <div className="text-[11px] mono-num text-[var(--text-muted)] break-all">{b.backupPath}</div>
                </div>

                <div className="flex flex-col items-end gap-1.5 shrink-0">
                  <div className="flex items-center gap-1.5">
                    <Button
                      size="sm"
                      variant="secondary"
                      icon={<FolderOpen className="w-3 h-3" />}
                      onClick={() => onOpenBackup(b.backupId)}
                    >
                      Abrir pasta
                    </Button>
                    {confirmRemoveBackupId === b.backupId ? (
                      <>
                        <Button
                          size="sm"
                          variant="danger"
                          onClick={() => onConfirmRemove(b.backupId, b.isOriginal)}
                        >
                          {b.isOriginal ? 'Confirmar remoção do Original' : 'Confirmar remoção'}
                        </Button>
                        <Button size="sm" variant="secondary" onClick={() => onRequestRemove(null)}>
                          Cancelar
                        </Button>
                      </>
                    ) : (
                      <Button
                        size="sm"
                        variant="danger"
                        icon={<Trash2 className="w-3 h-3" />}
                        onClick={() => onRequestRemove(b.backupId)}
                      >
                        Remover
                      </Button>
                    )}
                  </div>
                  {confirmRemoveBackupId === b.backupId && b.isOriginal && (
                    <div className="text-[11px] text-[var(--warn)] max-w-md text-right">
                      Atenção: este é o backup Original (primeiro driver exportado para este dispositivo). Ele nunca é
                      apagado automaticamente e costuma ser o ponto de recuperação mais valioso.
                    </div>
                  )}
                </div>
              </ListRow>
            ))}
          </List>
        </div>
      )}
    </Panel>
  );
}
