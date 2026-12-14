import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  ExternalLink,
  HelpCircle,
  Loader2,
  Monitor,
  RefreshCw,
  RotateCw,
  ShieldCheck,
  XCircle
} from 'lucide-react';
import type {
  GpuAdapterDriverReport,
  GpuCompatibilityDecision,
  GpuDriverBranch,
  GpuDriverOffer,
  GpuDriversStatusReport,
  GpuInstallJobState,
  GpuInstallJobStatus
} from '@shared/types/gpu-drivers';
import { Button, EmptyState, Panel, Toast } from '@renderer/components/ui';
import { formatDateTime, textOrUnavailable, UNAVAILABLE } from '@renderer/lib/format';

function gpuTokenToText(color: string): string {
  if (color.includes('--ok')) return 'text-[var(--ok)]';
  if (color.includes('--danger')) return 'text-[var(--danger)]';
  if (color.includes('--warn')) return 'text-[var(--warn)]';
  if (color.includes('--accent')) return 'text-[var(--accent)]';
  return 'text-[var(--text-secondary)]';
}

function gpuDecisionClass(bg: string, color: string): string {
  const txt = gpuTokenToText(color);
  if (bg.includes('--risk-safe-bg')) return `bg-[var(--risk-safe-bg)] ${txt}`;
  if (bg.includes('--risk-moderate-bg')) return `bg-[var(--risk-moderate-bg)] ${txt}`;
  if (bg.includes('--risk-experimental-bg')) return `bg-[var(--risk-experimental-bg)] ${txt}`;
  if (bg.includes('--accent-soft')) return `bg-[var(--accent-soft)] ${txt}`;
  return `bg-[var(--bg-elevated)] ${txt}`;
}

const BRANCH_LABELS: Record<GpuDriverBranch, string> = {
  recommended: 'Recomendado',
  optional: 'Opcional',
  beta: 'Beta',
  'game-ready': 'Game Ready',
  studio: 'Studio',
  professional: 'Profissional',
  legacy: 'Legado / Segurança',
  oem: 'OEM do fabricante'
};

const PACKAGE_TYPE_LABELS: Record<GpuDriverOffer['packageType'], string> = {
  'driver+software': 'Driver + Software do fabricante',
  'software-only': 'Somente aplicativo do fabricante',
  'driver-only': 'Somente driver oficial',
  'manual-page': 'Consulta na página oficial'
};

const DECISION_BADGE: Record<GpuCompatibilityDecision, { label: string; color: string; bg: string }> = {
  'amd-adrenalin-supported': {
    label: 'AMD Adrenalin compatível',
    color: 'var(--accent)',
    bg: 'var(--accent-soft)'
  },
  'nvidia-app-supported': {
    label: 'NVIDIA App compatível',
    color: 'var(--accent)',
    bg: 'var(--accent-soft)'
  },
  'legacy-driver-only': {
    label: 'Somente driver compatível',
    color: 'var(--warn)',
    bg: 'var(--risk-moderate-bg)'
  },
  'up-to-date': {
    label: 'Driver atualizado',
    color: 'var(--ok)',
    bg: 'var(--risk-safe-bg)'
  },
  'oem-or-pro-required': {
    label: 'OEM / Profissional',
    color: 'var(--warn)',
    bg: 'var(--risk-moderate-bg)'
  },
  ambiguous: {
    label: 'Compatibilidade não confirmada',
    color: 'var(--warn)',
    bg: 'var(--risk-moderate-bg)'
  },
  'unsupported-vendor': {
    label: 'Outro fabricante',
    color: 'var(--text-secondary)',
    bg: 'var(--bg-elevated)'
  }
};

const JOB_STATUS_LABELS: Record<GpuInstallJobStatus, { label: string; color: string }> = {
  idle: { label: 'Ocioso', color: 'var(--text-muted)' },
  downloading: { label: 'Baixando', color: 'var(--accent)' },
  verifying: { label: 'Verificando', color: 'var(--accent)' },
  'installer-opened': { label: 'Instalador aberto', color: 'var(--accent)' },
  'reboot-required': { label: 'Reinicialização necessária', color: 'var(--warn)' },
  confirmed: { label: 'Atualização confirmada', color: 'var(--ok)' },
  failed: { label: 'Falhou', color: 'var(--danger)' },
  inconclusive: { label: 'Resultado inconclusivo', color: 'var(--warn)' }
};

export function GpuDriversTab() {
  const [report, setReport] = useState<GpuDriversStatusReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [job, setJob] = useState<GpuInstallJobState | null>(null);
  const [reviewTarget, setReviewTarget] = useState<{
    gpu: GpuAdapterDriverReport;
    offer: GpuDriverOffer;
  } | null>(null);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = async (forceRefresh = false) => {
    setLoading(true);
    setError(null);
    try {
      const data = await window.coreshift.gpuDrivers.status(forceRefresh);
      setReport(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load(false);
    void window.coreshift.gpuDrivers.jobState().then(setJob).catch(() => {});
    const unsub = window.coreshift.gpuDrivers.onJobChanged((nextJob) => {
      setJob(nextJob);
      if (
        nextJob.status === 'confirmed' ||
        nextJob.status === 'reboot-required' ||
        nextJob.status === 'inconclusive'
      ) {
        void load(true);
      }
    });
    return () => unsub();
  }, []);

  const isJobActive = Boolean(
    job && (job.status === 'downloading' || job.status === 'verifying' || job.status === 'installer-opened')
  );

  const handleConfirmOffer = async () => {
    if (!reviewTarget || isJobActive) return;
    setStarting(true);
    setError(null);
    try {
      const nextJob = await window.coreshift.gpuDrivers.startOffer(
        reviewTarget.gpu.gpuId,
        reviewTarget.offer.offerId
      );
      setJob(nextJob);
      setReviewTarget(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setStarting(false);
    }
  };

  const openOfficialUrl = (url: string | null) => {
    if (!url) return;
    void window.coreshift.app.openExternal(url);
  };

  return (
    <div className="space-y-4">
      <Panel
        title="Drivers de vídeo (AMD e NVIDIA)"
        description={
          report
            ? `Identificação por VEN/DEV/SUBSYS com validação de integridade. ${report.osSummary}${
                report.isHybridSystem ? ' • Sistema híbrido' : ''
              }`
            : 'Identificação por IDs de hardware (VEN/DEV/SUBSYS), verificação separada de driver e software do fabricante e validação de integridade.'
        }
        actions={
          <Button
            size="sm"
            variant="secondary"
            loading={loading}
            disabled={isJobActive}
            icon={<RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />}
            onClick={() => void load(true)}
          >
            {loading ? 'Reverificando…' : 'Reverificar drivers'}
          </Button>
        }
      />

      {error && <Toast tone="danger" message={error} onDismiss={() => setError(null)} />}

      {report && report.pendingUpdates.some((p) => p.status === 'pending-reboot') && (
        <Panel className="border-[var(--warn)] space-y-2 text-[12.5px]">
          <div className="font-semibold text-[var(--warn)] flex items-center gap-2">
            <RotateCw className="w-4 h-4 shrink-0" aria-hidden="true" />
            Atualização aguardando reinicialização do Windows
          </div>
          {report.pendingUpdates
            .filter((p) => p.status === 'pending-reboot')
            .map((p) => (
              <div key={p.id} className="text-[var(--text-secondary)]">
                <strong>{p.gpuName}</strong> — iniciada em {formatDateTime(p.createdAt)} (anterior:{' '}
                <span className="mono-num">{p.previousDriverVersion ?? UNAVAILABLE}</span>
                {p.expectedDriverVersion ? `, esperada: ${p.expectedDriverVersion}` : ''}). Após reiniciar o PC, abra
                esta aba ou clique em <em>Reverificar drivers</em> para confirmar automaticamente.
              </div>
            ))}
        </Panel>
      )}

      {job && job.status !== 'idle' && (
        <Panel className="space-y-2 text-[12.5px]">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2">
              {isJobActive && <Loader2 className="w-4 h-4 text-[var(--accent)] animate-spin" aria-hidden="true" />}
              {job.status === 'confirmed' && <CheckCircle2 className="w-4 h-4 text-[var(--ok)]" aria-hidden="true" />}
              {job.status === 'failed' && <XCircle className="w-4 h-4 text-[var(--danger)]" aria-hidden="true" />}
              {(job.status === 'reboot-required' || job.status === 'inconclusive') && (
                <HelpCircle className="w-4 h-4 text-[var(--warn)]" aria-hidden="true" />
              )}
              <span className="font-semibold">{job.offerTitle ?? 'Instalação de driver de vídeo'}</span>
              {job.gpuName && <span className="text-[var(--text-muted)]">({job.gpuName})</span>}
            </div>
            <span className={`font-semibold ${gpuTokenToText(JOB_STATUS_LABELS[job.status].color)}`}>
              {JOB_STATUS_LABELS[job.status].label}
              {job.status === 'downloading' && job.progressPct !== null ? ` (${job.progressPct}%)` : ''}
            </span>
          </div>

          {job.status === 'downloading' && job.progressPct !== null && (
            <div className="h-1.5 rounded-full bg-[var(--bg-elevated)] overflow-hidden">
              <div className="h-full rounded-full bg-[var(--accent)]" style={{ width: `${job.progressPct}%` }} />
            </div>
          )}

          {job.message && <p className="text-[var(--text-secondary)] selectable">{job.message}</p>}

          {job.status === 'failed' && job.officialFallbackUrl && (
            <Button
              size="sm"
              variant="secondary"
              icon={<ExternalLink className="w-3.5 h-3.5" />}
              onClick={() => openOfficialUrl(job.officialFallbackUrl)}
            >
              Abrir página oficial do fabricante
            </Button>
          )}
        </Panel>
      )}

      {reviewTarget && (
        <Panel
          title="Revisar e confirmar ação de driver de vídeo"
          className="border-[var(--accent-border)] space-y-3 text-[12.5px]"
        >
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 p-3 rounded-[var(--radius-control)] bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
            <div>
              <span className="text-[var(--text-muted)]">GPU selecionada: </span>
              <strong>{reviewTarget.gpu.name}</strong>
            </div>
            <div>
              <span className="text-[var(--text-muted)]">Tipo de pacote: </span>
              {PACKAGE_TYPE_LABELS[reviewTarget.offer.packageType]} ({BRANCH_LABELS[reviewTarget.offer.branch]})
            </div>
            <div className="mono-num">
              <span className="text-[var(--text-muted)]">Versão atual: </span>
              {reviewTarget.gpu.installedDriverCommercial ??
                reviewTarget.gpu.installedDriverVersion ??
                UNAVAILABLE}
            </div>
            <div className="mono-num">
              <span className="text-[var(--text-muted)]">Versão proposta: </span>
              {reviewTarget.offer.proposedVersion ?? 'Consultar no instalador/página oficial'}
            </div>
            <div>
              <span className="text-[var(--text-muted)]">Fonte oficial: </span>
              {reviewTarget.offer.sourceLabel}
            </div>
            <div>
              <span className="text-[var(--text-muted)]">Data de lançamento: </span>
              {reviewTarget.offer.releaseDate ?? UNAVAILABLE}
            </div>
          </div>

          <div className="p-3 rounded-[var(--radius-control)] bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-secondary)] space-y-1">
            <div className="font-medium text-[var(--text-primary)] flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 text-[var(--warn)]" aria-hidden="true" />
              Avisos importantes antes de prosseguir:
            </div>
            <ul className="list-disc pl-4 space-y-0.5">
              <li>A instalação de drivers pode solicitar elevação administrativa (UAC).</li>
              <li>A tela pode piscar ou ficar temporariamente sem imagem durante a atualização do driver.</li>
              <li>Pode ser necessário reiniciar o computador ao final (você mantém o controle sobre quando reiniciar).</li>
              <li>Nenhuma limpeza agressiva, desinstalação prévia ou downgrade é executada pelo CoreShift.</li>
            </ul>
          </div>

          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="primary"
              loading={starting}
              disabled={isJobActive}
              icon={
                reviewTarget.offer.hasDirectDownload ? (
                  <Download className="w-3.5 h-3.5" />
                ) : (
                  <ExternalLink className="w-3.5 h-3.5" />
                )
              }
              onClick={() => void handleConfirmOffer()}
            >
              {starting ? 'Iniciando…' : `Confirmar: ${reviewTarget.offer.title}`}
            </Button>
            <Button size="sm" variant="secondary" onClick={() => setReviewTarget(null)}>
              Cancelar
            </Button>
          </div>
        </Panel>
      )}

      <div className="space-y-3">
        {(report?.gpus ?? []).map((gpu) => {
          const badge = DECISION_BADGE[gpu.decision];
          return (
            <Panel key={gpu.gpuId} className="space-y-3 text-[12.5px]">
              <div className="flex items-start justify-between gap-3 flex-wrap">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <Monitor className="w-4 h-4 text-[var(--accent)] shrink-0" aria-hidden="true" />
                    <span className="font-semibold text-[14px] text-[var(--text-primary)]">{gpu.name}</span>
                    <span className="px-2 py-0.5 rounded-[var(--radius-control)] bg-[var(--bg-elevated)] text-[11px] text-[var(--text-secondary)]">
                      {gpu.vendor}
                    </span>
                    <span className="px-2 py-0.5 rounded-[var(--radius-control)] bg-[var(--bg-elevated)] text-[11px] text-[var(--text-muted)]">
                      {gpu.isIntegrated ? 'Integrada' : 'Dedicada'}
                    </span>
                    {gpu.isOemSystem && gpu.oemManufacturer && (
                      <span className="px-2 py-0.5 rounded-[var(--radius-control)] bg-[var(--bg-elevated)] text-[11px] text-[var(--text-muted)]">
                        OEM: {gpu.oemManufacturer}
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)] mono-num selectable">
                    VEN: {gpu.pnpIds.ven ?? UNAVAILABLE} • DEV: {gpu.pnpIds.dev ?? UNAVAILABLE} • SUBSYS:{' '}
                    {gpu.pnpIds.subsys ?? UNAVAILABLE}
                  </div>
                </div>

                <span
                  className={`px-2.5 py-1 rounded-[var(--radius-control)] text-[11px] font-medium shrink-0 ${gpuDecisionClass(
                    badge.bg,
                    badge.color
                  )}`}
                >
                  {badge.label}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div className="p-2.5 rounded-[var(--radius-control)] bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
                  <div className="text-[11px] text-[var(--text-muted)]">Driver instalado (Windows)</div>
                  <div className="font-semibold mono-num mt-0.5">{textOrUnavailable(gpu.installedDriverVersion)}</div>
                  {gpu.installedDriverCommercial && (
                    <div className="text-[11px] text-[var(--accent)] mono-num">
                      Comercial: {gpu.installedDriverCommercial}
                    </div>
                  )}
                </div>

                <div className="p-2.5 rounded-[var(--radius-control)] bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
                  <div className="text-[11px] text-[var(--text-muted)]">Software do fabricante</div>
                  <div className="font-semibold mt-0.5">
                    {gpu.software.installed
                      ? `${gpu.software.name ?? 'Instalado'}${gpu.software.version ? ` (${gpu.software.version})` : ''}`
                      : 'Não detectado'}
                  </div>
                </div>

                <div className="p-2.5 rounded-[var(--radius-control)] bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
                  <div className="text-[11px] text-[var(--text-muted)]">Análise de compatibilidade</div>
                  <div className="font-semibold mt-0.5">{gpu.decisionHeadline}</div>
                </div>
              </div>

              <p className="text-[var(--text-secondary)]">{gpu.decisionDetail}</p>

              {gpu.offers.length > 0 && (
                <div className="flex items-center gap-2 flex-wrap pt-1">
                  {gpu.offers.map((offer) => (
                    <Button
                      key={offer.offerId}
                      size="sm"
                      variant="secondary"
                      disabled={isJobActive}
                      icon={
                        offer.hasDirectDownload ? (
                          <Download className="w-3.5 h-3.5" />
                        ) : (
                          <ExternalLink className="w-3.5 h-3.5" />
                        )
                      }
                      onClick={() => setReviewTarget({ gpu, offer })}
                    >
                      {offer.title}
                      {offer.proposedVersion ? ` (${offer.proposedVersion})` : ''}
                    </Button>
                  ))}
                </div>
              )}
            </Panel>
          );
        })}

        {!loading && report && report.gpus.length === 0 && (
          <Panel>
            <EmptyState
              icon={<ShieldCheck className="w-5 h-5" />}
              title="Nenhum adaptador de vídeo identificado"
              description="Reverifique os drivers para consultar novamente os adaptadores de vídeo no Windows."
              actionLabel="Reverificar drivers"
              onAction={() => void load(true)}
            />
          </Panel>
        )}
      </div>
    </div>
  );
}
