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
import { formatDateTime, textOrUnavailable, UNAVAILABLE } from '@renderer/lib/format';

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
    bg: 'rgba(245,165,36,0.14)'
  },
  'up-to-date': {
    label: 'Driver atualizado',
    color: 'var(--ok)',
    bg: 'rgba(52,211,153,0.14)'
  },
  'oem-or-pro-required': {
    label: 'OEM / Profissional',
    color: 'var(--warn)',
    bg: 'rgba(245,165,36,0.14)'
  },
  ambiguous: {
    label: 'Compatibilidade não confirmada',
    color: 'var(--warn)',
    bg: 'rgba(245,165,36,0.14)'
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
      {/* Cabeçalho */}
      <div className="card p-4 flex items-center justify-between flex-wrap gap-3 text-xs">
        <div className="space-y-0.5">
          <div className="font-semibold text-sm flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[var(--accent)]" />
            Drivers de vídeo (AMD &amp; NVIDIA)
          </div>
          <p className="text-[var(--text-secondary)]">
            Identificação por IDs de hardware (VEN/DEV/SUBSYS), verificação separada de driver e software do fabricante,
            e validação de integridade antes de qualquer instalador.
          </p>
          {report && (
            <div className="text-[11px] text-[var(--text-muted)] mono-num">
              {report.osSummary}
              {report.isHybridSystem ? ' • Sistema híbrido (múltiplos adaptadores)' : ''}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={() => void load(true)}
          disabled={loading || isJobActive}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] cursor-pointer disabled:opacity-45"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          {loading ? 'Reverificando…' : 'Reverificar drivers'}
        </button>
      </div>

      {error && <div className="card p-3 text-xs text-[var(--danger)] border-[var(--danger)]">{error}</div>}

      {/* Atualizações pendentes de reinicialização */}
      {report && report.pendingUpdates.some((p) => p.status === 'pending-reboot') && (
        <div className="card p-4 border-[var(--warn)]/60 space-y-2 text-xs">
          <div className="font-semibold text-[var(--warn)] flex items-center gap-2">
            <RotateCw className="w-4 h-4 shrink-0" />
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
        </div>
      )}

      {/* Acompanhamento de instalação */}
      {job && job.status !== 'idle' && (
        <div className="card p-4 space-y-2 text-xs">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2">
              {isJobActive && <Loader2 className="w-4 h-4 text-[var(--accent)] animate-spin" />}
              {job.status === 'confirmed' && <CheckCircle2 className="w-4 h-4 text-[var(--ok)]" />}
              {job.status === 'failed' && <XCircle className="w-4 h-4 text-[var(--danger)]" />}
              {(job.status === 'reboot-required' || job.status === 'inconclusive') && (
                <HelpCircle className="w-4 h-4 text-[var(--warn)]" />
              )}
              <span className="font-semibold">{job.offerTitle ?? 'Instalação de driver de vídeo'}</span>
              {job.gpuName && <span className="text-[var(--text-muted)]">({job.gpuName})</span>}
            </div>
            <span className="font-semibold" style={{ color: JOB_STATUS_LABELS[job.status].color }}>
              {JOB_STATUS_LABELS[job.status].label}
              {job.status === 'downloading' && job.progressPct !== null ? ` (${job.progressPct}%)` : ''}
            </span>
          </div>

          {job.status === 'downloading' && job.progressPct !== null && (
            <div className="h-1.5 rounded-full bg-[var(--bg-elevated)] overflow-hidden">
              <div
                className="h-full rounded-full"
                style={{ width: `${job.progressPct}%`, backgroundColor: 'var(--accent)' }}
              />
            </div>
          )}

          {job.message && <p className="text-[var(--text-secondary)] selectable">{job.message}</p>}

          {job.status === 'failed' && job.officialFallbackUrl && (
            <button
              type="button"
              onClick={() => openOfficialUrl(job.officialFallbackUrl)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent-text)] cursor-pointer"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              Abrir página oficial do fabricante
            </button>
          )}
        </div>
      )}

      {/* Revisão e confirmação explícita antes de iniciar qualquer oferta */}
      {reviewTarget && (
        <div className="card p-4 border-[var(--accent-border)] space-y-3 text-xs">
          <div className="font-semibold text-sm">Revisar e confirmar ação de driver de vídeo</div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 p-3 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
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

          <div className="p-3 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-secondary)] space-y-1">
            <div className="font-medium text-[var(--text-primary)] flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 text-[var(--warn)]" />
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
            <button
              type="button"
              disabled={starting || isJobActive}
              onClick={() => void handleConfirmOffer()}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg font-medium text-[#061210] cursor-pointer disabled:opacity-45"
              style={{ backgroundColor: 'var(--accent)' }}
            >
              {reviewTarget.offer.hasDirectDownload ? (
                <Download className="w-3.5 h-3.5" />
              ) : (
                <ExternalLink className="w-3.5 h-3.5" />
              )}
              {starting ? 'Iniciando…' : `Confirmar: ${reviewTarget.offer.title}`}
            </button>
            <button
              type="button"
              onClick={() => setReviewTarget(null)}
              className="px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] cursor-pointer"
            >
              Cancelar
            </button>
          </div>
        </div>
      )}

      {/* Lista de GPUs detectadas */}
      <div className="space-y-3">
        {(report?.gpus ?? []).map((gpu) => {
          const badge = DECISION_BADGE[gpu.decision];
          return (
            <div key={gpu.gpuId} className="card p-4 space-y-3 text-xs">
              <div className="flex items-start justify-between gap-3 flex-wrap">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <Monitor className="w-4 h-4 text-[var(--accent)] shrink-0" />
                    <span className="font-semibold text-sm">{gpu.name}</span>
                    <span className="px-2 py-0.5 rounded bg-[var(--bg-elevated)] text-[11px] text-[var(--text-secondary)]">
                      {gpu.vendor}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-[var(--bg-elevated)] text-[11px] text-[var(--text-muted)]">
                      {gpu.isIntegrated ? 'Integrada' : 'Dedicada'}
                    </span>
                    {gpu.isOemSystem && gpu.oemManufacturer && (
                      <span className="px-2 py-0.5 rounded bg-[var(--bg-elevated)] text-[11px] text-[var(--text-muted)]">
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
                  className="px-2.5 py-1 rounded-full text-[11px] font-medium shrink-0"
                  style={{ backgroundColor: badge.bg, color: badge.color }}
                >
                  {badge.label}
                </span>
              </div>

              {/* Driver & Software detectados */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div className="p-2.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
                  <div className="text-[11px] text-[var(--text-muted)]">Driver instalado (Windows)</div>
                  <div className="font-semibold mono-num mt-0.5">
                    {textOrUnavailable(gpu.installedDriverVersion)}
                  </div>
                  {gpu.installedDriverCommercial && (
                    <div className="text-[11px] text-[var(--accent)] mono-num">
                      Comercial: {gpu.installedDriverCommercial}
                    </div>
                  )}
                </div>

                <div className="p-2.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
                  <div className="text-[11px] text-[var(--text-muted)]">Software do fabricante</div>
                  <div className="font-semibold mt-0.5">
                    {gpu.software.installed
                      ? `${gpu.software.name ?? 'Instalado'}${gpu.software.version ? ` (${gpu.software.version})` : ''}`
                      : 'Não detectado'}
                  </div>
                </div>

                <div className="p-2.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
                  <div className="text-[11px] text-[var(--text-muted)]">Análise de compatibilidade</div>
                  <div className="font-semibold mt-0.5">{gpu.decisionHeadline}</div>
                </div>
              </div>

              <p className="text-[var(--text-secondary)]">{gpu.decisionDetail}</p>

              {/* Ofertas / Ações */}
              {gpu.offers.length > 0 && (
                <div className="flex items-center gap-2 flex-wrap pt-1">
                  {gpu.offers.map((offer) => (
                    <button
                      key={offer.offerId}
                      type="button"
                      disabled={isJobActive}
                      onClick={() => setReviewTarget({ gpu, offer })}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent-text)] font-medium cursor-pointer disabled:opacity-45"
                    >
                      {offer.hasDirectDownload ? (
                        <Download className="w-3.5 h-3.5" />
                      ) : (
                        <ExternalLink className="w-3.5 h-3.5" />
                      )}
                      {offer.title}
                      {offer.proposedVersion ? ` (${offer.proposedVersion})` : ''}
                    </button>
                  ))}
                </div>
              )}
            </div>
          );
        })}

        {!loading && report && report.gpus.length === 0 && (
          <div className="card p-6 text-center text-xs text-[var(--text-muted)]">
            Nenhum adaptador de vídeo identificado no inventário atual.
          </div>
        )}
      </div>
    </div>
  );
}
