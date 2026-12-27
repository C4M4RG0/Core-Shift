import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  HelpCircle,
  Loader2,
  ShieldCheck,
  XCircle
} from 'lucide-react';
import type { DriverQueueState, ResolvedDriverDevice } from '@shared/types/drivers-center';
import { Button, Checkbox, List, ListRow, Panel } from '@renderer/components/ui';
import { QUEUE_STATUS_META } from './drivers-ui-constants';

function tokenToTextClass(color: string): string {
  if (color.includes('--ok')) return 'text-[var(--ok)]';
  if (color.includes('--danger')) return 'text-[var(--danger)]';
  if (color.includes('--warn')) return 'text-[var(--warn)]';
  if (color.includes('--accent')) return 'text-[var(--accent)]';
  if (color.includes('--text-muted')) return 'text-[var(--text-muted)]';
  return 'text-[var(--text-secondary)]';
}

interface DriversReviewPanelProps {
  selectedPairs: ReadonlyArray<{ device: ResolvedDriverDevice; offer: ResolvedDriverDevice['offers'][number] }>;
  createRestorePoint: boolean;
  starting: boolean;
  isRunning: boolean;
  userIsAdmin: boolean;
  onChangeRestorePoint: (checked: boolean) => void;
  onConfirmStart: () => void;
  onCancel: () => void;
}

export function DriversReviewPanel({
  selectedPairs,
  createRestorePoint,
  starting,
  isRunning,
  userIsAdmin,
  onChangeRestorePoint,
  onConfirmStart,
  onCancel
}: DriversReviewPanelProps) {
  return (
    <Panel
      title={`Revisão da fila de drivers (${selectedPairs.length} item(ns))`}
      description="Cada pacote será baixado de domínio oficial, validado por assinatura digital/publicador (e SHA-256 quando publicado), terá o driver anterior exportado quando suportado e será executado um por vez."
      className="border-[var(--accent-border)] space-y-3 text-[12.5px]"
    >
      <List ariaLabel="Drivers selecionados para instalação">
        {selectedPairs.map(({ device, offer }) => (
          <ListRow key={`${device.deviceId}::${offer.offerId}`} className="flex-wrap gap-2 py-2 text-[11px]">
            <span>
              <strong>{device.displayName}</strong> — {offer.title} ({offer.sourceLabel})
            </span>
            <span className="mono-num text-[var(--accent)]">
              {offer.currentVersion ?? 'Não instalado'} → {offer.proposedVersion ?? 'Oficial'}
              {offer.isNetworkDisruptive ? ' • Rede (queda temporária esperada)' : ''}
            </span>
          </ListRow>
        ))}
      </List>

      <Checkbox
        label="Criar ponto de restauração do Windows antes de iniciar (se falhar, você decide se quer continuar)"
        checked={createRestorePoint}
        onChange={(e) => onChangeRestorePoint(e.target.checked)}
      />

      {!userIsAdmin && (
        <div role="note" className="flex items-start gap-2 text-[var(--text-secondary)]">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[var(--warn)]" aria-hidden="true" />
          <span>
            O CoreShift não está aberto como administrador. Alguns instaladores podem não abrir; nesse caso, nada é
            instalado, e basta abrir o CoreShift como administrador e tentar de novo.
          </span>
        </div>
      )}

      <div className="flex items-center gap-2">
        <Button
          size="sm"
          variant="primary"
          loading={starting}
          disabled={isRunning}
          onClick={onConfirmStart}
        >
          {starting ? 'Iniciando…' : 'Confirmar e iniciar instalação'}
        </Button>
        <Button size="sm" variant="secondary" onClick={onCancel}>
          Voltar
        </Button>
      </div>
    </Panel>
  );
}

interface DriversRestorePointDecisionPanelProps {
  message: string | null;
  busy: boolean;
  onContinue: () => void;
  onCancel: () => void;
}

/** Nada foi baixado nem instalado enquanto este painel está visível. */
export function DriversRestorePointDecisionPanel({
  message,
  busy,
  onContinue,
  onCancel
}: DriversRestorePointDecisionPanelProps) {
  return (
    <Panel className="border-[var(--warn)] space-y-2.5 text-[12.5px]">
      <div role="alert" className="space-y-1.5">
        <div className="flex items-center gap-2 font-semibold text-[var(--warn)]">
          <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>O ponto de restauração não pôde ser criado</span>
        </div>
        <p className="text-[var(--text-secondary)]">
          {message} Nada foi baixado nem instalado. Sem o ponto, pode ser mais difícil desfazer a instalação.
        </p>
      </div>
      <div className="flex items-center gap-2 flex-wrap">
        <Button size="sm" variant="primary" loading={busy} onClick={onContinue}>
          Continuar sem ponto de restauração
        </Button>
        <Button size="sm" variant="secondary" disabled={busy} onClick={onCancel}>
          Cancelar
        </Button>
      </div>
    </Panel>
  );
}

interface DriversQueuePanelProps {
  queue: DriverQueueState;
  isRunning: boolean;
  onStopAfterCurrent: () => void;
}

export function DriversQueuePanel({ queue, isRunning, onStopAfterCurrent }: DriversQueuePanelProps) {
  return (
    <Panel
      title={isRunning ? 'Fila de drivers em andamento' : 'Última fila de drivers concluída'}
      description={queue.restorePointMessage ?? undefined}
      actions={
        isRunning && !queue.stopAfterCurrent ? (
          <Button size="sm" variant="secondary" onClick={onStopAfterCurrent}>
            Parar após o item atual
          </Button>
        ) : undefined
      }
      padded={false}
    >
      <List ariaLabel="Fila de instalação de drivers" className="border-0">
        {queue.items.map((item) => {
          const meta = QUEUE_STATUS_META[item.status];
          return (
            <ListRow key={`${item.deviceId}::${item.offerId}`} className="flex-col items-stretch gap-1 py-2.5 px-4">
              <div className="flex items-center justify-between gap-2 flex-wrap text-[12.5px]">
                <div className="flex items-center gap-2">
                  {item.status === 'installed' && (
                    <CheckCircle2 className="w-3.5 h-3.5 text-[var(--ok)]" aria-hidden="true" />
                  )}
                  {item.status === 'failed' && (
                    <XCircle className="w-3.5 h-3.5 text-[var(--danger)]" aria-hidden="true" />
                  )}
                  {(item.status === 'kept-by-windows' ||
                    item.status === 'reboot-required' ||
                    item.status === 'inconclusive') && (
                    <HelpCircle className="w-3.5 h-3.5 text-[var(--warn)]" aria-hidden="true" />
                  )}
                  {isRunning && item.status === 'installing' && (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--accent)]" aria-hidden="true" />
                  )}
                  {!isRunning && item.status === 'queued' && (
                    <ShieldCheck className="w-3.5 h-3.5 text-[var(--text-muted)]" aria-hidden="true" />
                  )}
                  <span className="font-semibold text-[var(--text-primary)]">{item.deviceName}</span>
                  <span className="text-[11px] text-[var(--text-muted)]">{item.offerTitle}</span>
                </div>
                <span className={`font-medium ${tokenToTextClass(meta.color)}`}>{meta.label}</span>
              </div>
              {item.backupDetail && (
                <div className="text-[11px] text-[var(--text-muted)]">Recuperação: {item.backupDetail}</div>
              )}
              {item.message && <div className="text-[11px] text-[var(--text-secondary)]">{item.message}</div>}
              {item.fallbackManualUrl && (
                <div>
                  <Button
                    size="sm"
                    variant="ghost"
                    icon={<ExternalLink className="w-3 h-3" />}
                    onClick={() => void window.coreshift.app.openExternal(item.fallbackManualUrl!)}
                    className="h-6 px-1.5 text-[11px] text-[var(--accent)]"
                  >
                    Abrir página oficial para consulta manual
                  </Button>
                </div>
              )}
            </ListRow>
          );
        })}
      </List>
    </Panel>
  );
}
