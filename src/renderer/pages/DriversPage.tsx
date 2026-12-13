import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  CheckSquare,
  Cpu,
  Download,
  ExternalLink,
  EyeOff,
  Filter,
  FolderOpen,
  Globe,
  HardDrive,
  HelpCircle,
  Loader2,
  Monitor,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Square,
  Trash2,
  Usb,
  Wifi,
  XCircle
} from 'lucide-react';
import type {
  DriverAreaTab,
  DriverBackupRecord,
  DriverDeviceStatus,
  DriverOfferKind,
  DriverQueueItemStatus,
  DriverQueueState,
  DriversCenterScanReport,
  ResolvedDriverDevice
} from '@shared/types/drivers-center';
import { useAppStore } from '@renderer/stores/useAppStore';

const DEVICE_STATUS_META: Record<DriverDeviceStatus, { label: string; color: string }> = {
  'awaiting-query': { label: 'Aguardando consulta', color: 'var(--text-secondary)' },
  'update-available': { label: 'Atualização compatível encontrada', color: 'var(--accent)' },
  'up-to-date': { label: 'Atualizado', color: 'var(--ok)' },
  'no-update-found': { label: 'Sem atualização nas fontes consultadas', color: 'var(--ok)' },
  'windows-native-driver': { label: 'Driver nativo do Windows em uso', color: 'var(--ok)' },
  'gpu-audio-redirect': { label: 'Áudio da GPU — Drivers de vídeo', color: 'var(--accent)' },
  'incompatible-candidate': { label: 'Candidato incompatível', color: 'var(--danger)' },
  'source-unavailable': { label: 'Fonte indisponível', color: 'var(--warn)' },
  'missing-driver': { label: 'Driver ausente / com erro', color: 'var(--danger)' },
  'working-windows-hid': { label: 'Funcionando com driver do Windows', color: 'var(--ok)' },
  'model-unconfirmed': { label: 'Modelo não confirmado', color: 'var(--warn)' },
  inconclusive: { label: 'Compatibilidade inconclusiva', color: 'var(--warn)' },
  'inventory-only': { label: 'Somente inventário (boot/armazenamento)', color: 'var(--text-muted)' }
};

const SOURCE_STATUS_LABEL: Record<string, { label: string; color: string }> = {
  ok: { label: 'Respondido', color: 'var(--ok)' },
  'no-results': { label: 'Sem ofertas', color: 'var(--ok)' },
  'policy-blocked': { label: 'Bloqueado por política', color: 'var(--warn)' },
  timeout: { label: 'Timeout', color: 'var(--warn)' },
  unavailable: { label: 'Indisponível', color: 'var(--danger)' },
  inconclusive: { label: 'Inconclusivo', color: 'var(--warn)' },
  'not-consulted': { label: 'Não consultado', color: 'var(--text-muted)' },
  canceled: { label: 'Cancelado', color: 'var(--text-muted)' }
};

const OFFER_KIND_LABEL: Record<DriverOfferKind, string> = {
  'device-driver': 'Driver do dispositivo',
  'config-app': 'Aplicativo de configuração',
  'web-configurator': 'Configurador web',
  firmware: 'Firmware (somente consulta)'
};

const QUEUE_STATUS_META: Record<DriverQueueItemStatus, { label: string; color: string }> = {
  queued: { label: 'Na fila', color: 'var(--text-secondary)' },
  downloading: { label: 'Baixando pacote oficial', color: 'var(--accent)' },
  verifying: { label: 'Validando hash e assinatura', color: 'var(--accent)' },
  'backing-up': { label: 'Exportando driver atual', color: 'var(--accent)' },
  installing: { label: 'Instalando', color: 'var(--accent)' },
  installed: { label: 'Instalado e confirmado', color: 'var(--ok)' },
  'kept-by-windows': { label: 'Mantido pelo Windows', color: 'var(--warn)' },
  'reboot-required': { label: 'Reinicialização necessária', color: 'var(--warn)' },
  failed: { label: 'Falhou', color: 'var(--danger)' },
  inconclusive: { label: 'Resultado inconclusivo', color: 'var(--warn)' },
  'not-started': { label: 'Não iniciado', color: 'var(--text-muted)' },
  'manual-opened': { label: 'Página oficial aberta', color: 'var(--text-secondary)' }
};

const PLATFORM_LABEL = {
  'oem-laptop': 'Notebook OEM',
  'oem-desktop': 'Desktop OEM',
  'custom-desktop': 'PC montado (placa-mãe avulsa)',
  unknown: 'Plataforma não identificada'
} as const;

export function DriversPage() {
  const setRoute = useAppStore((s) => s.setRoute);
  const [tab, setTab] = useState<DriverAreaTab>('peripherals');
  const [report, setReport] = useState<DriversCenterScanReport | null>(null);
  const [scanning, setScanning] = useState(false);
  const [discoveringOnline, setDiscoveringOnline] = useState(false);
  const [onlyActionable, setOnlyActionable] = useState(false);
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());
  const [createRestorePoint, setCreateRestorePoint] = useState(true);
  const [reviewing, setReviewing] = useState(false);
  const [starting, setStarting] = useState(false);
  const [queue, setQueue] = useState<DriverQueueState | null>(null);
  const [backups, setBackups] = useState<DriverBackupRecord[]>([]);
  const [showBackups, setShowBackups] = useState(false);
  const [confirmRemoveBackupId, setConfirmRemoveBackupId] = useState<string | null>(null);
  const [exportMsg, setExportMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadBackups = async () => {
    try {
      setBackups(await window.coreshift.driversCenter.listBackups());
    } catch {
      // ignore
    }
  };

  const wasRunningRef = useRef(false);

  const scan = async (opts?: { queryOnlineSources?: boolean; forceRefresh?: boolean }) => {
    setScanning(true);
    if (opts?.queryOnlineSources) setDiscoveringOnline(true);
    setError(null);
    setReviewing(false);
    try {
      const rep = await window.coreshift.driversCenter.scan(opts);
      setReport(rep);
      setSelectedKeys(new Set());
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setScanning(false);
      setDiscoveringOnline(false);
    }
  };

  const handleCancelDiscovery = async () => {
    try {
      await window.coreshift.driversCenter.cancelDiscovery();
    } catch {
      // ignore
    }
  };

  const handleExportLog = async () => {
    setError(null);
    setExportMsg(null);
    try {
      const res = await window.coreshift.driversCenter.exportLog();
      if (res.saved && res.path) {
        setExportMsg(`Log sanitizado exportado para: ${res.path}`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleConfirmBoardRevision = async (rev: string) => {
    if (!rev) return;
    setError(null);
    try {
      const rep = await window.coreshift.driversCenter.confirmBoardRevision(rev);
      setReport(rep);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  useEffect(() => {
    void scan();
    void window.coreshift.driversCenter
      .queueState()
      .then((s) => {
        setQueue(s);
        wasRunningRef.current = s.running;
      })
      .catch(() => {});

    const unsub = window.coreshift.driversCenter.onQueueChanged((nextState) => {
      setQueue(nextState);
      if (wasRunningRef.current && !nextState.running) {
        void scan();
      }
      wasRunningRef.current = nextState.running;
    });
    return () => unsub();
  }, []);

  const isRunning = Boolean(queue?.running);

  const activeDevices = useMemo(() => {
    const list = tab === 'peripherals' ? report?.peripherals ?? [] : report?.motherboard ?? [];
    if (!onlyActionable) return list;
    return list.filter((d) => d.status === 'update-available' || d.status === 'missing-driver');
  }, [report, tab, onlyActionable]);

  const allDevicesById = useMemo(() => {
    const map = new Map<string, ResolvedDriverDevice>();
    for (const d of [...(report?.peripherals ?? []), ...(report?.motherboard ?? [])]) {
      map.set(d.deviceId, d);
    }
    return map;
  }, [report]);

  const toggleOffer = (deviceId: string, offerId: string, selectable: boolean) => {
    if (!selectable || isRunning) return;
    const key = `${deviceId}::${offerId}`;
    setReviewing(false);
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const selectedPairs = useMemo(() => {
    const pairs: Array<{ device: ResolvedDriverDevice; offer: ResolvedDriverDevice['offers'][number] }> = [];
    for (const key of selectedKeys) {
      const [deviceId, offerId] = key.split('::');
      if (!deviceId || !offerId) continue;
      const device = allDevicesById.get(deviceId);
      const offer = device?.offers.find((o) => o.offerId === offerId);
      if (device && offer && offer.selectable) {
        pairs.push({ device, offer });
      }
    }
    return pairs;
  }, [selectedKeys, allDevicesById]);

  const handleConfirmStart = async () => {
    if (selectedPairs.length === 0 || isRunning) return;
    setStarting(true);
    setError(null);
    try {
      const state = await window.coreshift.driversCenter.start({
        selections: selectedPairs.map((p) => ({ deviceId: p.device.deviceId, offerId: p.offer.offerId })),
        createRestorePoint,
        confirmed: true
      });
      setQueue(state);
      wasRunningRef.current = state.running;
      setReviewing(false);
      setSelectedKeys(new Set());
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setStarting(false);
    }
  };

  const handleConfirmModel = async (instanceId: string, modelId: string) => {
    if (!modelId) return;
    setError(null);
    try {
      const rep = await window.coreshift.driversCenter.confirmModel(instanceId, modelId);
      setReport(rep);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleIgnoreVersion = async (deviceId: string, offerId: string) => {
    setError(null);
    try {
      const rep = await window.coreshift.driversCenter.ignoreVersion(deviceId, offerId);
      setReport(rep);
      setSelectedKeys((prev) => {
        const next = new Set(prev);
        next.delete(`${deviceId}::${offerId}`);
        return next;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleUnignoreVersion = async (deviceId: string, offerId: string) => {
    setError(null);
    try {
      const rep = await window.coreshift.driversCenter.unignoreVersion(deviceId, offerId);
      setReport(rep);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleOpenOfferUrl = async (deviceId: string, offerId: string) => {
    setError(null);
    try {
      await window.coreshift.driversCenter.openOfferUrl(deviceId, offerId);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleStopAfterCurrent = async () => {
    try {
      const state = await window.coreshift.driversCenter.stopAfterCurrent();
      setQueue(state);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleOpenBackup = async (backupId: string) => {
    try {
      await window.coreshift.driversCenter.openBackup(backupId);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleRemoveBackup = async (backupId: string) => {
    try {
      const res = await window.coreshift.driversCenter.removeBackup(backupId);
      setConfirmRemoveBackupId(null);
      if (res.removed) {
        setExportMsg(res.message);
        await loadBackups();
      } else {
        setError(res.message);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="space-y-4 max-w-[1440px] mx-auto">
      {/* Painel de Backups persistentes de drivers (fora de %TEMP%) */}
      {showBackups && (
        <div className="card p-4 space-y-2.5 text-xs border-[var(--accent)]/40">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="font-semibold text-sm flex items-center gap-2">
              <FolderOpen className="w-4 h-4 text-[var(--accent)]" />
              Backups persistentes de drivers ({backups.length})
            </div>
            <span className="text-[11px] text-[var(--text-muted)]">
              Armazenados fora de %TEMP% (protegidos contra a Limpeza). Retenção automática preserva sempre o único ponto de recuperação.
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
                      {b.isOnlyRecoveryPoint && (
                        <span className="px-1.5 py-0.2 rounded bg-[var(--bg-surface)] text-[var(--warn)] text-[10px]">
                          Único ponto de recuperação
                        </span>
                      )}
                    </div>
                    <div className="text-[10.5px] mono-num text-[var(--text-muted)] break-all">{b.backupPath}</div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleOpenBackup(b.backupId)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--accent)] cursor-pointer"
                    >
                      <FolderOpen className="w-3 h-3" />
                      Abrir pasta
                    </button>
                    {confirmRemoveBackupId === b.backupId ? (
                      <>
                        <button
                          type="button"
                          onClick={() => void handleRemoveBackup(b.backupId)}
                          className="px-2.5 py-1 rounded-lg bg-[var(--danger)] text-white font-medium cursor-pointer"
                        >
                          Confirmar remoção
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmRemoveBackupId(null)}
                          className="px-2 py-1 rounded-lg border border-[var(--border-subtle)] cursor-pointer"
                        >
                          Cancelar
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmRemoveBackupId(b.backupId)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--danger)] text-[var(--danger)] cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                        Remover
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Cabeçalho e identidade do computador */}
      <div className="card p-4 space-y-3 text-xs">
        <div className="flex items-start justify-between flex-wrap gap-3">
          <div className="space-y-0.5">
            <h2 className="text-base font-semibold flex items-center gap-2">
              <Usb className="w-4 h-4 text-[var(--accent)]" />
              Central de Drivers — Periféricos &amp; Placa-mãe
            </h2>
            <p className="text-[var(--text-secondary)]">
              Inventário PnP real com catálogo oficial validado por VID/PID e VEN/DEV/SUBSYS, justificativa de compatibilidade e recuperação antes de alterações.
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => {
                const next = !showBackups;
                setShowBackups(next);
                if (next) void loadBackups();
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:border-[var(--accent)] cursor-pointer"
            >
              <FolderOpen className="w-3.5 h-3.5" />
              Backups de drivers ({backups.length})
            </button>
            <button
              type="button"
              onClick={() => setRoute('gpu')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:border-[var(--accent)] cursor-pointer"
            >
              <Monitor className="w-3.5 h-3.5" />
              Drivers de vídeo (GPU)
            </button>
            <button
              type="button"
              disabled={!report}
              onClick={() => void handleExportLog()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:border-[var(--accent)] cursor-pointer disabled:opacity-40"
            >
              <Download className="w-3.5 h-3.5" />
              Exportar log desta varredura
            </button>
            <button
              type="button"
              disabled={scanning || isRunning}
              onClick={() => void scan({ queryOnlineSources: false })}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:border-[var(--accent)] cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${scanning && !discoveringOnline ? 'animate-spin' : ''}`} />
              Reescanear local
            </button>
            {discoveringOnline ? (
              <button
                type="button"
                onClick={() => void handleCancelDiscovery()}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg border border-[var(--warn)] text-[var(--warn)] bg-[var(--bg-elevated)] cursor-pointer"
              >
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                Cancelar busca nas fontes
              </button>
            ) : (
              <button
                type="button"
                disabled={scanning || isRunning}
                onClick={() => void scan({ queryOnlineSources: true, forceRefresh: false })}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg font-medium cursor-pointer disabled:opacity-50"
                style={{ backgroundColor: 'var(--accent)', color: '#fff' }}
              >
                <Globe className="w-3.5 h-3.5" />
                Buscar atualizações nas fontes oficiais
              </button>
            )}
          </div>
        </div>

        {report && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 pt-2 border-t border-[var(--border-subtle)] text-[11px]">
            <div className="p-2.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
              <div className="text-[var(--text-muted)]">Computador / Plataforma</div>
              <div className="font-semibold mt-0.5">
                {report.platform.computerManufacturer ?? 'Desconhecido'} {report.platform.computerModel ?? ''}
              </div>
              <div className="text-[var(--accent-text)] mt-0.5">
                {PLATFORM_LABEL[report.platform.platformType]}
              </div>
            </div>
            <div className="p-2.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] space-y-1">
              <div className="text-[var(--text-muted)]">Placa-mãe e Revisão</div>
              <div className="font-semibold">
                {report.platform.boardManufacturer ?? 'Não disponível'} {report.platform.boardProduct ?? ''}
              </div>
              <div className="text-[var(--text-secondary)] mono-num flex items-center gap-2 flex-wrap">
                <span>
                  Revisão: {report.platform.boardRevision ?? 'Não informada'} (
                  {report.platform.boardRevisionSource === 'user-confirmed'
                    ? 'informada pelo usuário'
                    : report.platform.boardRevisionSource === 'detected'
                      ? 'detectada'
                      : 'desconhecida no SMBIOS'}
                  )
                </span>
                {report.platform.boardRevisionOptions && report.platform.boardRevisionOptions.length > 0 && (
                  <select
                    value={
                      report.platform.boardRevisionSource === 'user-confirmed'
                        ? report.platform.boardRevision ?? ''
                        : ''
                    }
                    onChange={(e) => void handleConfirmBoardRevision(e.target.value)}
                    className="px-2 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[11px]"
                  >
                    <option value="" disabled>
                      Confirmar revisão física...
                    </option>
                    {report.platform.boardRevisionOptions.map((rev) => (
                      <option key={rev} value={rev}>
                        rev. {rev}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            </div>
            <div className="p-2.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
              <div className="text-[var(--text-muted)]">Sistema Operacional</div>
              <div className="font-semibold mt-0.5">{report.platform.windowsCaption ?? 'Windows'}</div>
              <div className="text-[var(--text-secondary)] mono-num mt-0.5">
                Build {report.platform.windowsBuild || 'n/d'} • {report.platform.windowsArch} •{' '}
                {report.platform.userIsAdmin ? 'Administrador' : 'Coleta sem elevação'}
              </div>
            </div>
          </div>
        )}
      </div>

      {error && (
        <div className="card p-3 text-xs text-[var(--danger)] border-[var(--danger)] flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {exportMsg && (
        <div className="card p-3 text-xs text-[var(--ok)] border-[var(--ok)] selectable">
          {exportMsg}
        </div>
      )}

      {/* Pendências pós-reinicialização */}
      {report && report.pendingReboots.length > 0 && (
        <div className="card p-3.5 border-[var(--warn)] space-y-1.5 text-xs">
          <div className="font-semibold flex items-center gap-2 text-[var(--warn)]">
            <RotateCcw className="w-4 h-4" />
            Verificação pós-reinicialização
          </div>
          {report.pendingReboots.slice(0, 4).map((p) => (
            <div key={p.id} className="text-[11px] text-[var(--text-secondary)] flex items-center justify-between gap-2">
              <span>
                <strong>{p.deviceName}</strong> ({p.previousVersion ?? 'anterior'} → {p.expectedVersion ?? 'nova'})
              </span>
              <span
                className="font-medium"
                style={{ color: p.status === 'verified' ? 'var(--ok)' : 'var(--warn)' }}
              >
                {p.status === 'verified' ? 'Confirmado após reinicialização' : 'Aguardando reinicialização'}
              </span>
            </div>
          ))}
        </div>
      )}

      {/* Guias e filtros */}
      <div className="flex items-center justify-between flex-wrap gap-3 text-xs">
        <div
          role="tablist"
          aria-label="Guias da Central de Drivers"
          className="inline-flex items-center gap-1 p-1 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)]"
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'peripherals'}
            onClick={() => setTab('peripherals')}
            className="cs-focus-ring px-3.5 py-1.5 rounded-lg font-medium transition-colors cursor-pointer"
            style={{
              backgroundColor: tab === 'peripherals' ? 'var(--accent-soft)' : 'transparent',
              color: tab === 'peripherals' ? 'var(--accent-text)' : 'var(--text-secondary)',
              border: tab === 'peripherals' ? '1px solid var(--accent-border)' : '1px solid transparent'
            }}
          >
            Periféricos ({report?.peripherals.length ?? 0})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'motherboard'}
            onClick={() => setTab('motherboard')}
            className="cs-focus-ring px-3.5 py-1.5 rounded-lg font-medium transition-colors cursor-pointer"
            style={{
              backgroundColor: tab === 'motherboard' ? 'var(--accent-soft)' : 'transparent',
              color: tab === 'motherboard' ? 'var(--accent-text)' : 'var(--text-secondary)',
              border: tab === 'motherboard' ? '1px solid var(--accent-border)' : '1px solid transparent'
            }}
          >
            Placa-mãe e componentes ({report?.motherboard.length ?? 0})
          </button>
        </div>

        <div className="flex items-center gap-3 flex-wrap">
          <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={onlyActionable}
              onChange={(e) => setOnlyActionable(e.target.checked)}
              className="accent-[var(--accent)]"
            />
            <Filter className="w-3.5 h-3.5 text-[var(--text-muted)]" />
            <span>Somente driver ausente ou atualização confirmada</span>
          </label>

          {selectedPairs.length > 0 && !isRunning && !reviewing && (
            <button
              type="button"
              onClick={() => setReviewing(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg font-medium cursor-pointer"
              style={{ backgroundColor: 'var(--accent)', color: '#fff' }}
            >
              Revisar e instalar ({selectedPairs.length})
            </button>
          )}
        </div>
      </div>

      {/* Painel de revisão antes da fila */}
      {reviewing && selectedPairs.length > 0 && (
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
              onChange={(e) => setCreateRestorePoint(e.target.checked)}
              className="accent-[var(--accent)]"
            />
            <span>Criar ponto de restauração do Windows antes de iniciar (quando permitido)</span>
          </label>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={starting || isRunning}
              onClick={() => void handleConfirmStart()}
              className="px-3.5 py-1.5 rounded-lg font-medium cursor-pointer disabled:opacity-50"
              style={{ backgroundColor: 'var(--accent)', color: '#fff' }}
            >
              {starting ? 'Iniciando...' : 'Confirmar e iniciar instalação'}
            </button>
            <button
              type="button"
              onClick={() => setReviewing(false)}
              className="px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] cursor-pointer"
            >
              Voltar
            </button>
          </div>
        </div>
      )}

      {/* Fila ativa / recente */}
      {queue && queue.items.length > 0 && (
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
                onClick={() => void handleStopAfterCurrent()}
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
                    <div className="text-[11px] text-[var(--text-muted)]">
                      Recuperação: {item.backupDetail}
                    </div>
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
      )}

      {/* Lista de dispositivos da guia ativa */}
      <div className="space-y-3">
        {activeDevices.length === 0 && !scanning && (
          <div className="card p-6 text-center text-xs text-[var(--text-secondary)]">
            {onlyActionable
              ? 'Nenhum dispositivo com driver ausente ou atualização confirmada nesta guia.'
              : 'Nenhum dispositivo detectado nesta categoria.'}
          </div>
        )}

        {activeDevices.map((dev) => {
          const stMeta = DEVICE_STATUS_META[dev.status];
          return (
            <div key={dev.deviceId} className="card p-4 space-y-3 text-xs">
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
                    <span className="px-2 py-0.5 rounded bg-[var(--bg-elevated)] text-[10px] mono-num">
                      {dev.busType}
                    </span>
                  </div>
                  <div className="text-[11px] mono-num text-[var(--text-muted)]">
                    {dev.hardwareIdSummary} • Driver: {dev.driverVersion ?? 'Não instalado'} ({dev.driverProvider ?? 'n/d'}
                    {dev.driverInfName ? ` / ${dev.driverInfName}` : ''})
                  </div>
                  <div className="text-[11px] text-[var(--text-secondary)]">{dev.statusSummary}</div>

                  {/* Painel explicável de evidências e fontes consultadas */}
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
                          ID de correspondência: <span className="text-[var(--text-primary)]">{dev.analysis.matchedHardwareId}</span>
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
                            onClick={() => setRoute('gpu')}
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

              {/* Confirmação de modelo para receptores/IDs compartilhados */}
              {dev.requiresModelConfirmation && dev.ambiguousModelOptions.length > 0 && (
                <div className="p-3 rounded-lg bg-[var(--bg-elevated)] border border-[var(--warn)] flex items-center justify-between gap-3 flex-wrap">
                  <span className="text-[11px] text-[var(--warn)] font-medium">
                    Selecione o modelo exato conectado a este receptor para validar as ofertas oficiais:
                  </span>
                  <select
                    defaultValue=""
                    onChange={(e) => void handleConfirmModel(dev.instanceId, e.target.value)}
                    className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs"
                  >
                    <option value="" disabled>
                      Escolher modelo exato...
                    </option>
                    {dev.ambiguousModelOptions.map((opt) => (
                      <option key={opt.modelId} value={opt.modelId}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* Ofertas associadas ao dispositivo */}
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
                                onClick={() => toggleOffer(dev.deviceId, offer.offerId, offer.selectable)}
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
                              <div className="text-[11px] text-[var(--text-secondary)]">
                                {offer.compatibilityReason}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                            {(offer.delivery === 'manual-link' || offer.delivery === 'web-link') && (
                              <button
                                type="button"
                                onClick={() => void handleOpenOfferUrl(dev.deviceId, offer.offerId)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--accent)] text-[11px] cursor-pointer"
                              >
                                <ExternalLink className="w-3 h-3" />
                                {offer.actionLabel}
                              </button>
                            )}

                            {offer.selectable && !offer.ignored && (
                              <button
                                type="button"
                                onClick={() => void handleIgnoreVersion(dev.deviceId, offer.offerId)}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                              >
                                <EyeOff className="w-3 h-3" />
                                Ignorar esta versão
                              </button>
                            )}

                            {offer.ignored && (
                              <button
                                type="button"
                                onClick={() => void handleUnignoreVersion(dev.deviceId, offer.offerId)}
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
        })}
      </div>
    </div>
  );
}
