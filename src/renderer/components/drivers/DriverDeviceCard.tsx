import {
  Cpu,
  ExternalLink,
  EyeOff,
  Globe,
  HardDrive,
  Monitor,
  Usb,
  Wifi
} from 'lucide-react';
import type { ResolvedDriverDevice } from '@shared/types/drivers-center';
import { Button, Checkbox, List, ListRow, Panel, Select } from '@renderer/components/ui';
import {
  DEVICE_STATUS_META,
  OFFER_KIND_LABEL,
  SOURCE_STATUS_LABEL
} from './drivers-ui-constants';

function tokenToTextClass(color: string): string {
  if (color.includes('--ok')) return 'text-[var(--ok)]';
  if (color.includes('--danger')) return 'text-[var(--danger)]';
  if (color.includes('--warn')) return 'text-[var(--warn)]';
  if (color.includes('--accent')) return 'text-[var(--accent)]';
  if (color.includes('--text-muted')) return 'text-[var(--text-muted)]';
  return 'text-[var(--text-secondary)]';
}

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
    <Panel className="space-y-3 text-[12.5px]">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div className="space-y-1 min-w-0 flex-1">
          <div className="flex items-center gap-2 flex-wrap">
            {dev.category === 'storage' ? (
              <HardDrive className="w-4 h-4 text-[var(--text-muted)]" aria-hidden="true" />
            ) : dev.category === 'wifi' || dev.category === 'ethernet' || dev.category === 'bluetooth' ? (
              <Wifi className="w-4 h-4 text-[var(--accent)]" aria-hidden="true" />
            ) : dev.tab === 'motherboard' ? (
              <Cpu className="w-4 h-4 text-[var(--accent)]" aria-hidden="true" />
            ) : (
              <Usb className="w-4 h-4 text-[var(--accent)]" aria-hidden="true" />
            )}
            <span className="font-semibold text-[14px] text-[var(--text-primary)]">{dev.displayName}</span>
            {dev.brand && (
              <span className="px-2 py-0.5 rounded-[var(--radius-control)] bg-[var(--bg-elevated)] text-[11px]">
                {dev.brand}
              </span>
            )}
            <span className="px-2 py-0.5 rounded-[var(--radius-control)] bg-[var(--bg-elevated)] text-[11px] mono-num">
              {dev.busType}
            </span>
          </div>
          <div className="text-[11px] mono-num text-[var(--text-muted)]">
            {dev.hardwareIdSummary} • Driver: {dev.driverVersion ?? 'Não instalado'} ({dev.driverProvider ?? 'n/d'}
            {dev.driverInfName ? ` / ${dev.driverInfName}` : ''})
          </div>
          <div className="text-[11px] text-[var(--text-secondary)]">{dev.statusSummary}</div>

          {dev.analysis && (
            <div className="mt-2 p-2.5 rounded-[var(--radius-control)] bg-[var(--bg-elevated)] border border-[var(--border-subtle)] space-y-1.5 text-[11px]">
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
                      className="px-2 py-0.5 rounded-[var(--radius-control)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] inline-flex items-center gap-1"
                    >
                      <span>{src.label}:</span>
                      <strong className={tokenToTextClass(sMeta.color)}>{sMeta.label}</strong>
                      {src.fromCache && <span className="text-[11px] text-[var(--text-muted)]">(cache)</span>}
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
                <div className="text-[var(--accent)]">
                  <strong>Versão da suíte vs. driver individual:</strong> {dev.analysis.versionScopeNote}
                </div>
              )}

              {dev.status === 'gpu-audio-redirect' && (
                <div className="pt-1">
                  <Button
                    size="sm"
                    variant="secondary"
                    icon={<Monitor className="w-3 h-3" />}
                    onClick={onOpenGpuRoute}
                  >
                    Abrir Drivers de vídeo (GPU)
                  </Button>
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
                    <div key={idx} className="text-[11px] text-[var(--text-secondary)]">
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
          className={`px-2.5 py-1 rounded-[var(--radius-control)] bg-[var(--bg-elevated)] font-medium shrink-0 ${tokenToTextClass(
            stMeta.color
          )}`}
        >
          {stMeta.label}
        </span>
      </div>

      {dev.requiresModelConfirmation && dev.ambiguousModelOptions.length > 0 && (
        <div className="p-3 rounded-[var(--radius-control)] bg-[var(--bg-elevated)] border border-[var(--warn)] flex items-end justify-between gap-3 flex-wrap">
          <span className="text-[11px] text-[var(--warn)] font-medium">
            Selecione o modelo exato conectado a este receptor para validar as ofertas oficiais:
          </span>
          <Select
            label="Modelo exato"
            defaultValue=""
            onChange={(e) => onConfirmModel(dev.instanceId, e.target.value)}
            options={[
              { value: '', label: 'Escolher modelo…' },
              ...dev.ambiguousModelOptions.map((opt) => ({ value: opt.modelId, label: opt.label }))
            ]}
          />
        </div>
      )}

      {dev.offers.length > 0 && (
        <List ariaLabel={`Ofertas de driver para ${dev.displayName}`}>
          {dev.offers.map((offer) => {
            const key = `${dev.deviceId}::${offer.offerId}`;
            const checked = selectedKeys.has(key);
            return (
              <ListRow key={offer.offerId} selected={checked} className="items-start flex-wrap gap-3 py-3">
                <div className="flex items-start gap-2.5 min-w-0 flex-1">
                  {offer.selectable ? (
                    <Checkbox
                      label=""
                      aria-label={`Selecionar ${offer.title}`}
                      disabled={isRunning}
                      checked={checked}
                      onChange={() => onToggleOffer(dev.deviceId, offer.offerId, offer.selectable)}
                    />
                  ) : offer.kind === 'web-configurator' ? (
                    <Globe className="w-4 h-4 text-[var(--accent)] shrink-0 mt-0.5" aria-hidden="true" />
                  ) : (
                    <ExternalLink className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0 mt-0.5" aria-hidden="true" />
                  )}

                  <div className="space-y-0.5 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-semibold text-[var(--text-primary)]">{offer.title}</span>
                      <span className="px-1.5 py-0.5 rounded-[var(--radius-control)] bg-[var(--bg-elevated)] text-[11px]">
                        {OFFER_KIND_LABEL[offer.kind]}
                      </span>
                      {offer.requiresReboot && (
                        <span className="px-1.5 py-0.5 rounded-[var(--radius-control)] bg-[var(--bg-elevated)] text-[var(--warn)] text-[11px]">
                          Requer reinicialização
                        </span>
                      )}
                      {offer.ignored && (
                        <span className="px-1.5 py-0.5 rounded-[var(--radius-control)] bg-[var(--bg-elevated)] text-[var(--text-muted)] text-[11px]">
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
                    <Button
                      size="sm"
                      variant="secondary"
                      icon={<ExternalLink className="w-3 h-3" />}
                      onClick={() => onOpenOfferUrl(dev.deviceId, offer.offerId)}
                    >
                      {offer.actionLabel}
                    </Button>
                  )}

                  {offer.selectable && !offer.ignored && (
                    <Button
                      size="sm"
                      variant="ghost"
                      icon={<EyeOff className="w-3 h-3" />}
                      onClick={() => onIgnoreVersion(dev.deviceId, offer.offerId)}
                    >
                      Ignorar versão
                    </Button>
                  )}

                  {offer.ignored && (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => onUnignoreVersion(dev.deviceId, offer.offerId)}
                    >
                      Restaurar oferta
                    </Button>
                  )}
                </div>
              </ListRow>
            );
          })}
        </List>
      )}
    </Panel>
  );
}
