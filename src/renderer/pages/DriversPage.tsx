import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Download,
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
import {
  Button,
  Checkbox,
  EmptyState,
  List,
  ListRow,
  Panel,
  Select,
  Tabs,
  Toast
} from '@renderer/components/ui';
import { useAppStore } from '@renderer/stores/useAppStore';
import { PLATFORM_LABEL } from '@renderer/components/drivers/drivers-ui-constants';
import { DriversBackupsPanel } from '@renderer/components/drivers/DriversBackupsPanel';
import {
  DriversQueuePanel,
  DriversRestorePointDecisionPanel,
  DriversReviewPanel
} from '@renderer/components/drivers/DriversQueuePanel';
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
  const [cancelledRunId, setCancelledRunId] = useState<string | null>(null);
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

  const handleContinueWithoutRestorePoint = async () => {
    if (!queue || isRunning) return;
    setStarting(true);
    setError(null);
    try {
      const state = await window.coreshift.driversCenter.start({
        selections: queue.items.map((i) => ({ deviceId: i.deviceId, offerId: i.offerId })),
        createRestorePoint: true,
        continueIfRestorePointFails: true,
        confirmed: true
      });
      setQueue(state);
      wasRunningRef.current = state.running;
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
    <div className="flex flex-col gap-[var(--space-panel-gap)]">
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
      <Panel
        title="Central de Drivers — Periféricos e placa-mãe"
        description="Inventário PnP real com catálogo oficial validado por VID/PID e VEN/DEV/SUBSYS, justificativa de compatibilidade e recuperação antes de alterações."
        actions={
          <div className="flex items-center gap-2 flex-wrap">
            <Button
              size="sm"
              variant="secondary"
              icon={<FolderOpen className="w-3.5 h-3.5" />}
              onClick={() => {
                const next = !showBackups;
                setShowBackups(next);
                if (next) void loadBackups();
              }}
            >
              Backups de drivers ({backups.length})
            </Button>
            <Button
              size="sm"
              variant="secondary"
              icon={<Monitor className="w-3.5 h-3.5" />}
              onClick={() => setRoute('gpu')}
            >
              Drivers de vídeo (GPU)
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={!report}
              icon={<Download className="w-3.5 h-3.5" />}
              onClick={() => void handleExportLog()}
            >
              Exportar log desta varredura
            </Button>
            <Button
              size="sm"
              variant="secondary"
              loading={scanning && !discoveringOnline}
              disabled={isRunning}
              icon={<RefreshCw className={`w-3.5 h-3.5 ${scanning && !discoveringOnline ? 'animate-spin' : ''}`} />}
              onClick={() => void scan({ queryOnlineSources: false })}
            >
              Reescanear local
            </Button>
            {discoveringOnline ? (
              <Button
                size="sm"
                variant="secondary"
                icon={<Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--warn)]" />}
                onClick={() => void handleCancelDiscovery()}
              >
                Cancelar busca nas fontes
              </Button>
            ) : (
              <Button
                size="sm"
                variant="primary"
                disabled={scanning || isRunning}
                icon={<Globe className="w-3.5 h-3.5" />}
                onClick={() => void scan({ queryOnlineSources: true, forceRefresh: false })}
              >
                Buscar atualizações nas fontes oficiais
              </Button>
            )}
          </div>
        }
        className="space-y-3"
      >
        {report && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 pt-2 border-t border-[var(--border-subtle)] text-[11px]">
            <div className="p-2.5 rounded-[var(--radius-control)] bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
              <div className="text-[var(--text-muted)]">Computador / Plataforma</div>
              <div className="font-semibold text-[12.5px] text-[var(--text-primary)] mt-0.5">
                {report.platform.computerManufacturer ?? 'Desconhecido'} {report.platform.computerModel ?? ''}
              </div>
              <div className="text-[var(--accent)] mt-0.5">
                {PLATFORM_LABEL[report.platform.platformType]}
              </div>
            </div>
            <div className="p-2.5 rounded-[var(--radius-control)] bg-[var(--bg-elevated)] border border-[var(--border-subtle)] space-y-1">
              <div className="text-[var(--text-muted)]">Placa-mãe e revisão</div>
              <div className="font-semibold text-[12.5px] text-[var(--text-primary)]">
                {report.platform.boardManufacturer ?? 'Não disponível'} {report.platform.boardProduct ?? ''}
              </div>
              <div className="text-[var(--text-secondary)] mono-num flex items-end gap-2 flex-wrap">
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
                  <Select
                    label="Revisão física"
                    value={
                      report.platform.boardRevisionSource === 'user-confirmed'
                        ? report.platform.boardRevision ?? ''
                        : ''
                    }
                    onChange={(e) => void handleConfirmBoardRevision(e.target.value)}
                    options={[
                      { value: '', label: 'Confirmar revisão…' },
                      ...report.platform.boardRevisionOptions.map((rev) => ({
                        value: rev,
                        label: `rev. ${rev}`
                      }))
                    ]}
                  />
                )}
              </div>
            </div>
            <div className="p-2.5 rounded-[var(--radius-control)] bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
              <div className="text-[var(--text-muted)]">Sistema operacional</div>
              <div className="font-semibold text-[12.5px] text-[var(--text-primary)] mt-0.5">
                {report.platform.windowsCaption ?? 'Windows'}
              </div>
              <div className="text-[var(--text-secondary)] mono-num mt-0.5">
                Build {report.platform.windowsBuild || 'n/d'} • {report.platform.windowsArch} •{' '}
                {report.platform.userIsAdmin ? 'Administrador' : 'Coleta sem elevação'}
              </div>
            </div>
          </div>
        )}
      </Panel>

      {error && <Toast tone="danger" message={error} onDismiss={() => setError(null)} />}
      {exportMsg && <Toast tone="safe" message={exportMsg} onDismiss={() => setExportMsg(null)} />}

      {report && report.pendingReboots.length > 0 && (
        <Panel
          title="Verificação pós-reinicialização"
          className="border-[var(--warn)]"
          padded={false}
        >
          <List ariaLabel="Drivers aguardando reinicialização" className="border-0">
            {report.pendingReboots.slice(0, 4).map((p) => (
              <ListRow key={p.id} className="text-[11px] py-2 px-4">
                <span className="text-[var(--text-secondary)] flex items-center gap-1.5">
                  <RotateCcw className="w-3.5 h-3.5 text-[var(--warn)] shrink-0" aria-hidden="true" />
                  <strong>{p.deviceName}</strong> ({p.previousVersion ?? 'anterior'} → {p.expectedVersion ?? 'nova'})
                </span>
                <span className={`font-medium ${p.status === 'verified' ? 'text-[var(--ok)]' : 'text-[var(--warn)]'}`}>
                  {p.status === 'verified' ? 'Confirmado após reinicialização' : 'Aguardando reinicialização'}
                </span>
              </ListRow>
            ))}
          </List>
        </Panel>
      )}

      {/* Guias e filtros */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <Tabs
          ariaLabel="Guias da Central de Drivers"
          items={[
            { id: 'peripherals' as DriverAreaTab, label: `Periféricos (${report?.peripherals.length ?? 0})` },
            {
              id: 'motherboard' as DriverAreaTab,
              label: `Placa-mãe e componentes (${report?.motherboard.length ?? 0})`
            }
          ]}
          activeId={tab}
          onChange={setTab}
        />

        <div className="flex items-center gap-3 flex-wrap">
          <Checkbox
            label="Somente driver ausente ou atualização confirmada"
            checked={onlyActionable}
            onChange={(e) => setOnlyActionable(e.target.checked)}
          />

          {selectedPairs.length > 0 && !isRunning && !reviewing && (
            <Button size="sm" variant="primary" onClick={() => setReviewing(true)}>
              Revisar e instalar ({selectedPairs.length})
            </Button>
          )}
        </div>
      </div>

      {reviewing && selectedPairs.length > 0 && (
        <DriversReviewPanel
          selectedPairs={selectedPairs}
          createRestorePoint={createRestorePoint}
          starting={starting}
          isRunning={isRunning}
          userIsAdmin={report?.platform.userIsAdmin ?? false}
          onChangeRestorePoint={setCreateRestorePoint}
          onConfirmStart={() => void handleConfirmStart()}
          onCancel={() => setReviewing(false)}
        />
      )}

      {queue?.awaitingRestorePointDecision && !isRunning && queue.runId !== cancelledRunId && (
        <DriversRestorePointDecisionPanel
          message={queue.restorePointMessage}
          busy={starting || scanning}
          onContinue={() => void handleContinueWithoutRestorePoint()}
          onCancel={() => setCancelledRunId(queue.runId)}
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
          <Panel>
            <EmptyState
              icon={<Usb className="w-5 h-5" />}
              title={
                onlyActionable
                  ? 'Nenhum dispositivo com driver ausente ou atualização confirmada'
                  : 'Nenhum dispositivo detectado nesta categoria'
              }
              description="Reescaneie localmente ou busque atualizações nas fontes oficiais."
              actionLabel={onlyActionable ? 'Mostrar todos os dispositivos' : 'Reescanear local'}
              onAction={
                onlyActionable
                  ? () => setOnlyActionable(false)
                  : () => void scan({ queryOnlineSources: false })
              }
            />
          </Panel>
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
