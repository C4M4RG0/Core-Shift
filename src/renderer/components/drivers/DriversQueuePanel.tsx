import {
  CheckCircle2,
  ExternalLink,
  HelpCircle,
  Loader2,
  ShieldCheck,
  XCircle
} from 'lucide-react';
import type { DriverQueueState, ResolvedDriverDevice } from '@shared/types/drivers-center';
import { QUEUE_STATUS_META } from './drivers-ui-constants';

interface DriversReviewPanelProps {
  selectedPairs: ReadonlyArray<{ device: ResolvedDriverDevice; offer: ResolvedDriverDevice['offers'][number] }>;
  createRestorePoint: boolean;
  starting: boolean;
  isRunning: boolean;
  onChangeRestorePoint: (checked: boolean) => void;
  onConfirmStart: () => void;
  onCancel: () => void;
}

export function DriversReviewPanel({
  selectedPairs,
  createRestorePoint,
  starting,
  isRunning,
  onChangeRestorePoint,
  onConfirmStart,
  onCancel
}: DriversReviewPanelProps) {
  return (
    <div className="card p-4 border-[var(--accent)] space-y-3 text-xs">
      <div className="font-semibold text-sm">
        Revisão da fila de drivers ({selectedPairs.length} item(ns))
      </div>
      <p className="text-[11px] text-[var(--text-secondary)]">
        Cada pacote será baixado de domínio oficial, validado por assinatura digital/publicador (e SHA-256 quando publicado), terá o driver anterior exportado quando suportado e será executado um por vez.
      </p>
      <ul className="space-y-1 text-[11px]">
        {selectedPairs.map(({ device, offer }) => (
          <li key={`${device.deviceId}::${offer.offerId}`} className="flex items-center justify-between gap-2 flex-wrap">
            <span>
              <strong>{device.displayName}</strong> — {offer.title} ({offer.sourceLabel})
            </span>
            <span className="mono-num text-[var(--accent-text)]">
              {offer.currentVersion ?? 'Não instalado'} → {offer.proposedVersion ?? 'Oficial'}
              {offer.isNetworkDisruptive ? ' • Rede (queda temporária esperada)' : ''}
            </span>
          </li>
        ))}
      </ul>

      <label className="inline-flex items-center gap-2 cursor-pointer select-none">
        <input
          type="checkbox"
          checked={createRestorePoint}
          onChange={(e) => onChangeRestorePoint(e.target.checked)}
          className="accent-[var(--accent)]"
        />
        <span>Criar ponto de restauração do Windows antes de iniciar (quando permitido)</span>
      </label>

      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={starting || isRunning}
          onClick={onConfirmStart}
          className="px-3.5 py-1.5 rounded-lg font-medium cursor-pointer disabled:opacity-50"
          style={{ backgroundColor: 'var(--accent)', color: '#fff' }}
        >
          {starting ? 'Iniciando...' : 'Confirmar e iniciar instalação'}
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] cursor-pointer"
        >
          Voltar
        </button>
      </div>
    </div>
  );
}

interface DriversQueuePanelProps {
  queue: DriverQueueState;
  isRunning: boolean;
  onStopAfterCurrent: () => void;
}

export function DriversQueuePanel({ queue, isRunning, onStopAfterCurrent }: DriversQueuePanelProps) {
  return (
    <div className="card p-4 space-y-3 text-xs">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div className="flex items-center gap-2 font-semibold">
          {isRunning ? (
            <Loader2 className="w-4 h-4 animate-spin text-[var(--accent)]" />
          ) : (
            <ShieldCheck className="w-4 h-4 text-[var(--ok)]" />
          )}
          <span>{isRunning ? 'Fila de drivers em andamento' : 'Última fila de drivers concluída'}</span>
        </div>
        {isRunning && !queue.stopAfterCurrent && (
          <button
            type="button"
            onClick={onStopAfterCurrent}
            className="px-3 py-1.5 rounded-lg border border-[var(--warn)] text-[var(--warn)] bg-[var(--bg-elevated)] cursor-pointer"
          >
            Parar após o item atual
          </button>
        )}
      </div>

      {queue.restorePointMessage && (
        <div className="text-[11px] text-[var(--text-secondary)]">{queue.restorePointMessage}</div>
      )}

      <div className="space-y-1.5">
        {queue.items.map((item) => {
          const meta = QUEUE_STATUS_META[item.status];
          return (
            <div
              key={`${item.deviceId}::${item.offerId}`}
              className="p-2.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] space-y-1"
            >
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2">
                  {item.status === 'installed' && <CheckCircle2 className="w-3.5 h-3.5 text-[var(--ok)]" />}
                  {item.status === 'failed' && <XCircle className="w-3.5 h-3.5 text-[var(--danger)]" />}
                  {(item.status === 'kept-by-windows' ||
                    item.status === 'reboot-required' ||
                    item.status === 'inconclusive') && <HelpCircle className="w-3.5 h-3.5 text-[var(--warn)]" />}
                  <span className="font-semibold">{item.deviceName}</span>
                  <span className="text-[11px] text-[var(--text-muted)]">{item.offerTitle}</span>
                </div>
                <span className="font-medium" style={{ color: meta.color }}>
                  {meta.label}
                </span>
              </div>
              {item.backupDetail && (
                <div className="text-[11px] text-[var(--text-muted)]">Recuperação: {item.backupDetail}</div>
              )}
              {item.message && <div className="text-[11px] text-[var(--text-secondary)]">{item.message}</div>}
              {item.fallbackManualUrl && (
                <button
                  type="button"
                  onClick={() => void window.coreshift.app.openExternal(item.fallbackManualUrl!)}
                  className="inline-flex items-center gap-1 text-[11px] text-[var(--accent-text)] hover:underline cursor-pointer"
                >
                  <ExternalLink className="w-3 h-3" />
                  Abrir página oficial para consulta manual
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
