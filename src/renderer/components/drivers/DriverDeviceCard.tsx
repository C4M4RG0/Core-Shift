import {
  CheckSquare,
  Cpu,
  ExternalLink,
  EyeOff,
  Globe,
  HardDrive,
  Monitor,
  Square,
  Usb,
  Wifi
} from 'lucide-react';
import type { ResolvedDriverDevice } from '@shared/types/drivers-center';
import {
  DEVICE_STATUS_META,
  OFFER_KIND_LABEL,
  SOURCE_STATUS_LABEL
} from './drivers-ui-constants';

interface DriverDeviceCardProps {
  device: ResolvedDriverDevice;
  selectedKeys: ReadonlySet<string>;
  isRunning: boolean;
  onOpenGpuRoute: () => void;
  onConfirmModel: (instanceId: string, modelId: string) => void;
  onToggleOffer: (deviceId: string, offerId: string, selectable: boolean) => void;
  onOpenOfferUrl: (deviceId: string, offerId: string) => void;
  onIgnoreVersion: (deviceId: string, offerId: string) => void;
  onUnignoreVersion: (deviceId: string, offerId: string) => void;
}

export function DriverDeviceCard({
  device: dev,
  selectedKeys,
  isRunning,
  onOpenGpuRoute,
  onConfirmModel,
  onToggleOffer,
  onOpenOfferUrl,
  onIgnoreVersion,
  onUnignoreVersion
}: DriverDeviceCardProps) {
  const stMeta = DEVICE_STATUS_META[dev.status];

  return (
    <div className="card p-4 space-y-3 text-xs">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div className="space-y-1 min-w-0 flex-1">
          <div className="flex items-center gap-2 flex-wrap">
            {dev.category === 'storage' ? (
              <HardDrive className="w-4 h-4 text-[var(--text-muted)]" />
            ) : dev.category === 'wifi' || dev.category === 'ethernet' || dev.category === 'bluetooth' ? (
              <Wifi className="w-4 h-4 text-[var(--accent)]" />
            ) : dev.tab === 'motherboard' ? (
              <Cpu className="w-4 h-4 text-[var(--accent)]" />
            ) : (
              <Usb className="w-4 h-4 text-[var(--accent)]" />
            )}
            <span className="font-semibold text-sm">{dev.displayName}</span>
            {dev.brand && (
              <span className="px-2 py-0.5 rounded bg-[var(--bg-elevated)] text-[10px]">{dev.brand}</span>
            )}
            <span className="px-2 py-0.5 rounded bg-[var(--bg-elevated)] text-[10px] mono-num">{dev.busType}</span>
          </div>
          <div className="text-[11px] mono-num text-[var(--text-muted)]">
            {dev.hardwareIdSummary} • Driver: {dev.driverVersion ?? 'Não instalado'} ({dev.driverProvider ?? 'n/d'}
            {dev.driverInfName ? ` / ${dev.driverInfName}` : ''})
          </div>
          <div className="text-[11px] text-[var(--text-secondary)]">{dev.statusSummary}</div>

          {dev.analysis && (
            <div className="mt-2 p-2.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] space-y-1.5 text-[11px]">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-[var(--text-muted)]">Fontes:</span>
                {dev.analysis.consultedSources.map((src) => {
                  const sMeta = SOURCE_STATUS_LABEL[src.status] ?? {
                    label: src.status,
                    color: 'var(--text-muted)'
                  };
                  return (
                    <span
                      key={src.source}
                      title={`${src.detail} (${new Date(src.consultedAt).toLocaleTimeString('pt-BR')})`}
                      className="px-2 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] inline-flex items-center gap-1"
                    >
                      <span>{src.label}:</span>
                      <strong style={{ color: sMeta.color }}>{sMeta.label}</strong>
                      {src.fromCache && <span className="text-[10px] text-[var(--text-muted)]">(cache)</span>}
                    </span>
                  );
                })}
              </div>

              {dev.analysis.matchedHardwareId && (
                <div className="text-[var(--text-muted)] mono-num">
                  ID de correspondência:{' '}
                  <span className="text-[var(--text-primary)]">{dev.analysis.matchedHardwareId}</span>
                </div>
              )}

              {dev.analysis.versionScopeNote && (
                <div className="text-[var(--accent-text)]">
                  <strong>Versão da suíte vs. driver individual:</strong> {dev.analysis.versionScopeNote}
                </div>
              )}

              {dev.status === 'gpu-audio-redirect' && (
                <div className="pt-1">
                  <button
                    type="button"
                    onClick={onOpenGpuRoute}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-[var(--accent)] text-[var(--accent-text)] bg-[var(--bg-surface)] cursor-pointer"
                  >
                    <Monitor className="w-3 h-3" />
                    Abrir Drivers de vídeo (GPU)
                  </button>
                </div>
              )}

              {dev.analysis.missingEvidence && (
                <div className="text-[var(--warn)]">
                  <strong>Evidência ausente:</strong> {dev.analysis.missingEvidence}
                </div>
              )}

              {dev.analysis.recommendedAction && (
                <div className="text-[var(--text-secondary)]">
                  <strong>Ação recomendada:</strong> {dev.analysis.recommendedAction}
                </div>
              )}

              {dev.analysis.rejectedCandidates.length > 0 && (
                <div className="space-y-1 pt-1 border-t border-[var(--border-subtle)]">
                  <div className="font-medium text-[var(--danger)]">
                    Candidatos rejeitados ({dev.analysis.rejectedCandidates.length}):
                  </div>
                  {dev.analysis.rejectedCandidates.map((rej, idx) => (
                    <div key={idx} className="text-[10px] text-[var(--text-secondary)]">
                      • <strong>{rej.title}</strong>
                      {rej.proposedVersion ? ` (${rej.proposedVersion})` : ''} — {rej.reason}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        <span
          className="px-2.5 py-1 rounded-lg bg-[var(--bg-elevated)] font-medium shrink-0"
          style={{ color: stMeta.color }}
        >
          {stMeta.label}
        </span>
      </div>

      {dev.requiresModelConfirmation && dev.ambiguousModelOptions.length > 0 && (
        <div className="p-3 rounded-lg bg-[var(--bg-elevated)] border border-[var(--warn)] flex items-center justify-between gap-3 flex-wrap">
          <span className="text-[11px] text-[var(--warn)] font-medium">
            Selecione o modelo exato conectado a este receptor para validar as ofertas oficiais:
          </span>
          <select
            defaultValue=""
            onChange={(e) => onConfirmModel(dev.instanceId, e.target.value)}
            className="px-2.5 py-1 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs"
          >
            <option value="" disabled>
              Escolher modelo...
            </option>
            {dev.ambiguousModelOptions.map((opt) => (
              <option key={opt.modelId} value={opt.modelId}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
      )}

      {dev.offers.length > 0 && (
        <div className="space-y-2 pt-1 border-t border-[var(--border-subtle)]">
          {dev.offers.map((offer) => {
            const key = `${dev.deviceId}::${offer.offerId}`;
            const checked = selectedKeys.has(key);
            return (
              <div
                key={offer.offerId}
                className="p-3 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] space-y-1.5"
              >
                <div className="flex items-start justify-between gap-3 flex-wrap">
                  <div className="flex items-start gap-2 min-w-0 flex-1">
                    {offer.selectable ? (
                      <button
                        type="button"
                        disabled={isRunning}
                        onClick={() => onToggleOffer(dev.deviceId, offer.offerId, offer.selectable)}
                        className="mt-0.5 cursor-pointer disabled:opacity-50"
                      >
                        {checked ? (
                          <CheckSquare className="w-4 h-4 text-[var(--accent)]" />
                        ) : (
                          <Square className="w-4 h-4 text-[var(--text-muted)]" />
                        )}
                      </button>
                    ) : offer.kind === 'web-configurator' ? (
                      <Globe className="w-4 h-4 text-[var(--accent)] shrink-0 mt-0.5" />
                    ) : (
                      <ExternalLink className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0 mt-0.5" />
                    )}

                    <div className="space-y-0.5 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-semibold">{offer.title}</span>
                        <span className="px-1.5 py-0.5 rounded bg-[var(--bg-surface)] text-[10px]">
                          {OFFER_KIND_LABEL[offer.kind]}
                        </span>
                        {offer.requiresReboot && (
                          <span className="px-1.5 py-0.5 rounded bg-[var(--bg-surface)] text-[var(--warn)] text-[10px]">
                            Requer reinicialização
                          </span>
                        )}
                        {offer.ignored && (
                          <span className="px-1.5 py-0.5 rounded bg-[var(--bg-surface)] text-[var(--text-muted)] text-[10px]">
                            Versão ignorada
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)]">
                        Fonte: {offer.sourceLabel}
                        {offer.proposedVersion && (
                          <span className="ml-2 mono-num">
                            ({offer.currentVersion ?? 'Não instalado'} → {offer.proposedVersion})
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-[var(--text-secondary)]">{offer.compatibilityReason}</div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                    {(offer.delivery === 'manual-link' || offer.delivery === 'web-link') && (
                      <button
                        type="button"
                        onClick={() => onOpenOfferUrl(dev.deviceId, offer.offerId)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--accent)] text-[11px] cursor-pointer"
                      >
                        <ExternalLink className="w-3 h-3" />
                        {offer.actionLabel}
                      </button>
                    )}

                    {offer.selectable && !offer.ignored && (
                      <button
                        type="button"
                        onClick={() => onIgnoreVersion(dev.deviceId, offer.offerId)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                      >
                        <EyeOff className="w-3 h-3" />
                        Ignorar esta versão
                      </button>
                    )}

                    {offer.ignored && (
                      <button
                        type="button"
                        onClick={() => onUnignoreVersion(dev.deviceId, offer.offerId)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[11px] cursor-pointer"
                      >
                        Restaurar
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
