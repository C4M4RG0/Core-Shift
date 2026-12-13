import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Download,
  Filter,
  FolderOpen,
  Globe,
  Loader2,
  Monitor,
  RefreshCw,
  RotateCcw,
  Usb
} from 'lucide-react';
import type {
  DriverAreaTab,
  DriverBackupRecord,
  DriverQueueState,
  DriversCenterScanReport,
  ResolvedDriverDevice
} from '@shared/types/drivers-center';
import { useAppStore } from '@renderer/stores/useAppStore';
import { PLATFORM_LABEL } from '@renderer/components/drivers/drivers-ui-constants';
import { DriversBackupsPanel } from '@renderer/components/drivers/DriversBackupsPanel';
import { DriversQueuePanel, DriversReviewPanel } from '@renderer/components/drivers/DriversQueuePanel';
import { DriverDeviceCard } from '@renderer/components/drivers/DriverDeviceCard';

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

  const handleRemoveBackup = async (backupId: string, confirmOriginal = false) => {
    try {
      const res = await window.coreshift.driversCenter.removeBackup(backupId, confirmOriginal);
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
      {showBackups && (
        <DriversBackupsPanel
          backups={backups}
          confirmRemoveBackupId={confirmRemoveBackupId}
          onRequestRemove={setConfirmRemoveBackupId}
          onOpenBackup={(id) => void handleOpenBackup(id)}
          onConfirmRemove={(id, confirmOrig) => void handleRemoveBackup(id, confirmOrig)}
        />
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
        <div className="card p-3 text-xs text-[var(--ok)] border-[var(--ok)] selectable">{exportMsg}</div>
      )}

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

      {reviewing && selectedPairs.length > 0 && (
        <DriversReviewPanel
          selectedPairs={selectedPairs}
          createRestorePoint={createRestorePoint}
          starting={starting}
          isRunning={isRunning}
          onChangeRestorePoint={setCreateRestorePoint}
          onConfirmStart={() => void handleConfirmStart()}
          onCancel={() => setReviewing(false)}
        />
      )}

      {queue && queue.items.length > 0 && (
        <DriversQueuePanel
          queue={queue}
          isRunning={isRunning}
          onStopAfterCurrent={() => void handleStopAfterCurrent()}
        />
      )}

      <div className="space-y-3">
        {activeDevices.length === 0 && !scanning && (
          <div className="card p-6 text-center text-xs text-[var(--text-secondary)]">
            {onlyActionable
              ? 'Nenhum dispositivo com driver ausente ou atualização confirmada nesta guia.'
              : 'Nenhum dispositivo detectado nesta categoria.'}
          </div>
        )}

        {activeDevices.map((dev) => (
          <DriverDeviceCard
            key={dev.deviceId}
            device={dev}
            selectedKeys={selectedKeys}
            isRunning={isRunning}
            onOpenGpuRoute={() => setRoute('gpu')}
            onConfirmModel={(instId, modelId) => void handleConfirmModel(instId, modelId)}
            onToggleOffer={toggleOffer}
            onOpenOfferUrl={(devId, offerId) => void handleOpenOfferUrl(devId, offerId)}
            onIgnoreVersion={(devId, offerId) => void handleIgnoreVersion(devId, offerId)}
            onUnignoreVersion={(devId, offerId) => void handleUnignoreVersion(devId, offerId)}
          />
        ))}
      </div>
    </div>
  );
}
