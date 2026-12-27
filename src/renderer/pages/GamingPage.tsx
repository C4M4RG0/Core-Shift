import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Gamepad2,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldCheck,
  SlidersHorizontal,
  Trash2
} from 'lucide-react';
import { analyzeBottleneck } from '@shared/lib/bottleneck';
import { translateAppError } from '@shared/lib/error-translator';
import type {
  DetectedGame,
  GamePlatform,
  GamingStatusReport,
  GpuPreferenceMode
} from '@shared/types/gaming';
import {
  Button,
  ChangeNote,
  EmptyState,
  List,
  ListRow,
  Panel,
  RiskMeter,
  Select,
  StateBadge,
  TextField,
  Toast
} from '@renderer/components/ui';
import { GamesDetectionNotice } from '@renderer/components/GamesDetectionNotice';
import { useAppStore } from '@renderer/stores/useAppStore';
import { formatPercent, UNAVAILABLE } from '@renderer/lib/format';
import { powerPlanChangedMessage, profileRemovedMessage } from '@renderer/lib/gaming-messages';

const PLATFORM_LABELS: Record<GamePlatform, string> = {
  steam: 'Steam',
  epic: 'Epic Games',
  xbox: 'Xbox / Store',
  gog: 'GOG Galaxy',
  ea: 'EA App',
  ubisoft: 'Ubisoft Connect',
  battlenet: 'Battle.net'
};

const GPU_PREF_LABELS: Record<GpuPreferenceMode, string> = {
  default: 'Padrão do Windows',
  'power-saving': 'Economia de energia',
  'high-performance': 'Alto desempenho (GPU dedicada)'
};

function boolLabel(val: boolean | null): string {
  if (val === null) return UNAVAILABLE;
  return val ? 'Ativo' : 'Desativado';
}

export function GamingPage() {
  const samples = useAppStore((s) => s.samples);
  const setRoute = useAppStore((s) => s.setRoute);

  const [report, setReport] = useState<GamingStatusReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [busyPlan, setBusyPlan] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [platformFilter, setPlatformFilter] = useState<'all' | GamePlatform>('all');
  const [search, setSearch] = useState('');

  const [editing, setEditing] = useState<DetectedGame | null>(null);
  const [editExe, setEditExe] = useState('');
  const [editGpuPref, setEditGpuPref] = useState<GpuPreferenceMode>('default');
  const [editPowerPlan, setEditPowerPlan] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);

  const loadStatus = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await window.coreshift.gaming.status();
      setReport(data);
    } catch {
      setError('Não foi possível consultar o status de jogos e planos de energia. Tente reescanear.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadStatus();
  }, []);

  const bottleneck = useMemo(() => analyzeBottleneck(samples), [samples]);
  const latestSample = samples.length > 0 ? samples[samples.length - 1] : null;
  const latestRamPct =
    latestSample && latestSample.memory.totalBytes > 0
      ? (latestSample.memory.usedBytes / latestSample.memory.totalBytes) * 100
      : null;

  const filteredGames = useMemo(() => {
    const games = report?.games ?? [];
    const q = search.trim().toLowerCase();
    return games.filter((g) => {
      if (platformFilter !== 'all' && g.platform !== platformFilter) return false;
      if (!q) return true;
      return (
        g.name.toLowerCase().includes(q) ||
        PLATFORM_LABELS[g.platform].toLowerCase().includes(q) ||
        (g.installDir?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [report?.games, platformFilter, search]);

  const handleSelectPlan = async (guid: string) => {
    setBusyPlan(true);
    setError(null);
    setNotice(null);
    try {
      const res = await window.coreshift.gaming.setPowerPlan(guid);
      setNotice(powerPlanChangedMessage(res.previousGuid));
      await loadStatus();
    } catch (err) {
      setError(translateAppError(err, 'Plano de energia').message);
    } finally {
      setBusyPlan(false);
    }
  };

  const handleRestorePlan = async () => {
    setBusyPlan(true);
    setError(null);
    setNotice(null);
    try {
      await window.coreshift.gaming.restorePowerPlan();
      setNotice('Plano de energia anterior restaurado.');
      await loadStatus();
    } catch (err) {
      setError(translateAppError(err, 'Plano de energia').message);
    } finally {
      setBusyPlan(false);
    }
  };

  const openEditor = (game: DetectedGame) => {
    setEditing(game);
    setEditExe(game.executablePath ?? '');
    setEditGpuPref(game.gpuPreference);
    setEditPowerPlan(game.profile?.preferredPowerPlanGuid ?? '');
    setEditNotes(game.profile?.notes ?? '');
    setError(null);
    setNotice(null);
  };

  const handleSaveProfile = async () => {
    if (!editing) return;
    setSavingProfile(true);
    setError(null);
    setNotice(null);
    try {
      await window.coreshift.gaming.saveProfile({
        gameId: editing.id,
        gameName: editing.name,
        platform: editing.platform,
        executablePath: editExe.trim() || null,
        gpuPreference: editGpuPref,
        preferredPowerPlanGuid: editPowerPlan || null,
        notes: editNotes.trim() || null
      });
      setNotice(
        editExe.trim()
          ? `Perfil salvo para ${editing.name} e preferência oficial de GPU sincronizada no Windows.`
          : `Perfil salvo para ${editing.name}. Informe o caminho do .exe para gravar a preferência oficial de GPU no Windows.`
      );
      setEditing(null);
      await loadStatus();
    } catch (err) {
      setError(translateAppError(err, 'Perfil do jogo').message);
    } finally {
      setSavingProfile(false);
    }
  };

  const handleDeleteProfile = async (game: DetectedGame) => {
    setError(null);
    setNotice(null);
    try {
      const res = await window.coreshift.gaming.deleteProfile(game.id);
      if (editing?.id === game.id) setEditing(null);
      setNotice(profileRemovedMessage(game.name, res));
      await loadStatus();
    } catch (err) {
      setError(translateAppError(err, 'Perfil do jogo').message);
    }
  };

  const detectionFailed = report?.detection.status === 'failed';

  const bottleneckWarning =
    bottleneck.status === 'memory-pressure' || bottleneck.status === 'cpu-bound';
  const bottleneckHealthy =
    bottleneck.status === 'gpu-bound' || bottleneck.status === 'balanced';

  const gpuPrefOptions = useMemo(
    () => [
      { value: 'default', label: GPU_PREF_LABELS.default },
      { value: 'high-performance', label: GPU_PREF_LABELS['high-performance'] },
      { value: 'power-saving', label: GPU_PREF_LABELS['power-saving'] }
    ],
    []
  );

  const powerPlanOptions = useMemo(
    () => [
      { value: '', label: 'Manter plano atual' },
      ...(report?.powerPlans ?? []).map((p) => ({ value: p.guid, label: p.name }))
    ],
    [report?.powerPlans]
  );

  return (
    <div className="flex flex-col gap-[var(--space-panel-gap)]">
      {/* Cabeçalho */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h2 className="text-[17px] font-semibold text-[var(--text-primary)]">
            Modo Gaming e perfis por jogo
          </h2>
          <p className="text-[12.5px] text-[var(--text-secondary)]">
            Detecção local nas 7 plataformas, preferência oficial de GPU do Windows e troca reversível de planos de energia.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="secondary"
            icon={<SlidersHorizontal className="w-3.5 h-3.5" />}
            onClick={() => setRoute('optimizations')}
          >
            Ajustar Modo de Jogo / HAGS
          </Button>
          <Button
            size="sm"
            variant="secondary"
            loading={loading}
            icon={<RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />}
            onClick={() => void loadStatus()}
          >
            Reescanear jogos
          </Button>
        </div>
      </div>

      {/* Aviso de integridade e anticheat */}
      <Panel>
        <div className="flex items-start gap-2.5 text-[12.5px] text-[var(--text-secondary)]">
          <ShieldCheck className="w-4 h-4 text-[var(--ok)] shrink-0 mt-0.5" aria-hidden="true" />
          <div>
            <span className="font-medium text-[var(--text-primary)]">Operação segura para jogos online:</span> o CoreShift
            nunca modifica arquivos protegidos de jogos, executáveis ou sistemas anticheat. A preferência de GPU usa apenas o
            registro oficial do Windows (DirectX UserGpuPreferences).
          </div>
        </div>
      </Panel>

      {error && <Toast tone="danger" message={error} onDismiss={() => setError(null)} />}
      {notice && <Toast tone="safe" message={notice} onDismiss={() => setNotice(null)} />}

      {report && (
        <GamesDetectionNotice detection={report.detection} loading={loading} onRescan={() => void loadStatus()} />
      )}

      {/* Resumo de status do Windows Gaming */}
      <Panel padded={false} className="overflow-hidden">
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[var(--border-subtle)]">
          <GamingStatCell
            label="Modo de Jogo (Windows)"
            value={boolLabel(report?.gameModeEnabled ?? null)}
            detail="HKCU\\SOFTWARE\\Microsoft\\GameBar"
          />
          <GamingStatCell
            label="Agendamento de GPU (HAGS)"
            value={boolLabel(report?.hagsEnabled ?? null)}
            detail="Hardware-Accelerated GPU Scheduling"
          />
          <GamingStatCell
            label="Captura em segundo plano (Game DVR)"
            value={boolLabel(report?.gameDvrEnabled ?? null)}
            detail="System\\GameConfigStore"
          />
          <GamingStatCell
            label="Jogos detectados"
            value={report && !detectionFailed ? String(report.games.length) : '—'}
            detail="Steam, Epic, Xbox, GOG, EA, Ubisoft, Battle.net"
          />
        </div>
      </Panel>

      {/* Planos de energia + Diagnóstico de gargalo ao vivo */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Panel
          title="Planos de energia do Windows"
          description="Alterne o plano ativo antes de jogar. O CoreShift memoriza o plano anterior desta sessão para restauração imediata."
          actions={
            report?.previousPowerPlanGuid ? (
              <Button
                size="sm"
                variant="secondary"
                loading={busyPlan}
                icon={<RotateCcw className="w-3.5 h-3.5" />}
                onClick={() => void handleRestorePlan()}
              >
                Restaurar plano anterior
              </Button>
            ) : undefined
          }
          padded={false}
        >
          {report && report.powerPlans.length > 0 ? (
            <List ariaLabel="Planos de energia do Windows" className="border-0">
              {report.powerPlans.map((plan) => (
                <ListRow key={plan.guid} selected={plan.active} className="flex-wrap gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="text-[12.5px] font-medium text-[var(--text-primary)] truncate">
                      {plan.name}
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)] mono-num truncate">{plan.guid}</div>
                  </div>
                  <div className="flex items-center gap-3 flex-wrap justify-end shrink-0">
                    <RiskMeter level="safe" />
                    <ChangeNote reversible restart="none" />
                    <StateBadge state={plan.active ? 'applied' : 'not-applied'} />
                    {!plan.active && (
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={busyPlan}
                        onClick={() => void handleSelectPlan(plan.guid)}
                      >
                        Ativar plano
                      </Button>
                    )}
                  </div>
                </ListRow>
              ))}
            </List>
          ) : (
            <div className="p-4">
              <EmptyState
                title={loading ? 'Consultando planos de energia…' : 'Nenhum plano de energia retornado pelo Windows'}
                description="Atualize a leitura para consultar novamente os planos configurados no sistema."
                actionLabel={loading ? undefined : 'Reescanear jogos'}
                onAction={loading ? undefined : () => void loadStatus()}
              />
            </div>
          )}
        </Panel>

        <Panel
          title="Telemetria ao vivo e diagnóstico de gargalos"
          actions={
            <span className="text-[11px] text-[var(--text-muted)] tabular-nums">
              {bottleneck.samplesUsed} amostras
            </span>
          }
          className="space-y-3"
        >
          <div className="grid grid-cols-3 divide-x divide-[var(--border-subtle)]">
            <div className="pr-3">
              <div className="text-[11px] text-[var(--text-muted)]">CPU atual</div>
              <div className="cs-display text-[22px] font-semibold text-[var(--text-primary)]">
                {latestSample ? formatPercent(latestSample.cpu.usagePct) : '—'}
              </div>
              <div className="text-[11px] text-[var(--text-muted)] tabular-nums">
                {latestSample
                  ? `Média: ${bottleneck.avgCpuPct !== null ? formatPercent(bottleneck.avgCpuPct) : '—'}`
                  : UNAVAILABLE}
              </div>
            </div>
            <div className="px-3">
              <div className="text-[11px] text-[var(--text-muted)]">GPU atual</div>
              <div className="cs-display text-[22px] font-semibold text-[var(--text-primary)]">
                {latestSample?.gpu.usagePct !== null && latestSample?.gpu.usagePct !== undefined
                  ? formatPercent(latestSample.gpu.usagePct)
                  : '—'}
              </div>
              <div className="text-[11px] text-[var(--text-muted)] tabular-nums">
                {latestSample?.gpu.usagePct !== null && latestSample?.gpu.usagePct !== undefined
                  ? `Média: ${bottleneck.avgGpuPct !== null ? formatPercent(bottleneck.avgGpuPct) : '—'}`
                  : UNAVAILABLE}
              </div>
            </div>
            <div className="pl-3">
              <div className="text-[11px] text-[var(--text-muted)]">RAM atual</div>
              <div className="cs-display text-[22px] font-semibold text-[var(--text-primary)]">
                {latestRamPct !== null ? formatPercent(latestRamPct) : '—'}
              </div>
              <div className="text-[11px] text-[var(--text-muted)] tabular-nums">
                {latestRamPct !== null
                  ? `Média: ${bottleneck.avgRamPct !== null ? formatPercent(bottleneck.avgRamPct) : '—'}`
                  : UNAVAILABLE}
              </div>
            </div>
          </div>

          <div
            className={`p-3 rounded-[var(--radius-control)] border bg-[var(--bg-elevated)] text-[12.5px] space-y-1 ${
              bottleneckWarning
                ? 'border-[var(--warn)]'
                : bottleneckHealthy
                  ? 'border-[var(--ok)]'
                  : 'border-[var(--border-subtle)]'
            }`}
          >
            <div
              className={`font-semibold flex items-center gap-1.5 ${
                bottleneckWarning
                  ? 'text-[var(--warn)]'
                  : bottleneckHealthy
                    ? 'text-[var(--ok)]'
                    : 'text-[var(--text-secondary)]'
              }`}
            >
              {bottleneckWarning ? (
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              ) : (
                <Activity className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              )}
              <span>{bottleneck.headline}</span>
            </div>
            <p className="text-[var(--text-secondary)]">{bottleneck.detail}</p>
          </div>
        </Panel>
      </div>

      {/* Biblioteca de jogos detectados */}
      <Panel
        title="Biblioteca de jogos detectados"
        description="Configure a preferência oficial de GPU do Windows e o perfil por jogo sem alterar arquivos do jogo."
        actions={
          <TextField
            label="Buscar jogo"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar jogo ou pasta…"
            className="w-full sm:w-64"
          />
        }
        className="space-y-4"
      >
        {/* Filtros de plataforma */}
        <div className="flex items-center gap-1.5 flex-wrap">
          <Button
            size="sm"
            variant={platformFilter === 'all' ? 'secondary' : 'ghost'}
            aria-pressed={platformFilter === 'all'}
            onClick={() => setPlatformFilter('all')}
          >
            Todas ({report?.games.length ?? 0})
          </Button>
          {(report?.platformsScanned ?? []).map((p) => (
            <Button
              key={p.platform}
              size="sm"
              variant={platformFilter === p.platform ? 'secondary' : 'ghost'}
              aria-pressed={platformFilter === p.platform}
              onClick={() => setPlatformFilter(p.platform)}
            >
              {PLATFORM_LABELS[p.platform]} ({p.count})
            </Button>
          ))}
        </div>

        {/* Editor de perfil inline */}
        {editing && (
          <Panel
            title={`Perfil: ${editing.name}`}
            description={`Plataforma: ${PLATFORM_LABELS[editing.platform]} • ID: ${editing.id}`}
            actions={
              <Button size="sm" variant="ghost" onClick={() => setEditing(null)}>
                Fechar editor
              </Button>
            }
            className="border-[var(--accent-border)] bg-[var(--bg-elevated)] space-y-3"
          >
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <Select
                label="Preferência de GPU (Windows DirectX)"
                value={editGpuPref}
                onChange={(e) => setEditGpuPref(e.target.value as GpuPreferenceMode)}
                options={gpuPrefOptions}
              />

              <Select
                label="Plano de energia preferido (opcional)"
                value={editPowerPlan}
                onChange={(e) => setEditPowerPlan(e.target.value)}
                options={powerPlanOptions}
              />

              <div className="md:col-span-2">
                <TextField
                  label="Caminho do executável (.exe) — necessário para gravar a preferência de GPU no Windows"
                  value={editExe}
                  onChange={(e) => setEditExe(e.target.value)}
                  placeholder="Ex.: C:\Program Files (x86)\Steam\steamapps\common\Jogo\jogo.exe"
                  className="mono-num"
                />
              </div>

              <div className="md:col-span-2">
                <TextField
                  label="Anotações pessoais (opcional)"
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  placeholder="Ex.: Limitar FPS a 144 no painel da GPU, DLSS Qualidade…"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              {editing.profile && (
                <Button
                  size="sm"
                  variant="danger"
                  icon={<Trash2 className="w-3.5 h-3.5" />}
                  onClick={() => void handleDeleteProfile(editing)}
                >
                  Remover perfil
                </Button>
              )}
              <Button
                size="sm"
                variant="primary"
                loading={savingProfile}
                icon={<Save className="w-3.5 h-3.5" />}
                onClick={() => void handleSaveProfile()}
              >
                {savingProfile ? 'Salvando…' : 'Salvar perfil'}
              </Button>
            </div>
          </Panel>
        )}

        {/* Lista de jogos */}
        {filteredGames.length > 0 ? (
          <List ariaLabel="Jogos detectados">
            {filteredGames.map((game) => (
              <ListRow key={game.id} className="flex-wrap gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[12.5px] font-semibold text-[var(--text-primary)]">{game.name}</span>
                    <span className="text-[11px] px-2 py-0.5 rounded-[var(--radius-control)] bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-secondary)]">
                      {PLATFORM_LABELS[game.platform]}
                    </span>
                    {game.gpuPreference !== 'default' && (
                      <span className="text-[11px] px-2 py-0.5 rounded-[var(--radius-control)] bg-[var(--accent-soft)] text-[var(--accent)]">
                        GPU: {GPU_PREF_LABELS[game.gpuPreference]}
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)] truncate mt-0.5 mono-num">
                    {game.executablePath ?? game.installDir ?? 'Caminho não identificado automaticamente'}
                  </div>
                  {game.profile?.notes && (
                    <div className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                      Nota: {game.profile.notes}
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-3 flex-wrap justify-end shrink-0">
                  <RiskMeter level="safe" />
                  <ChangeNote reversible restart="none" />
                  <StateBadge state={game.profile ? 'applied' : 'not-applied'} />
                  {game.profile?.preferredPowerPlanGuid && (
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={busyPlan}
                      onClick={() => void handleSelectPlan(game.profile!.preferredPowerPlanGuid!)}
                    >
                      Aplicar plano
                    </Button>
                  )}
                  <Button size="sm" variant="secondary" onClick={() => openEditor(game)}>
                    Configurar perfil
                  </Button>
                </div>
              </ListRow>
            ))}
          </List>
        ) : (
          <EmptyState
            icon={<Gamepad2 className="w-5 h-5" />}
            title={
              loading
                ? 'Escaneando bibliotecas locais…'
                : detectionFailed
                  ? 'Não foi possível detectar os jogos instalados'
                  : 'Nenhum jogo encontrado para o filtro atual'
            }
            description="Reescaneie as plataformas locais ou limpe os filtros para exibir todos os jogos detectados."
            actionLabel={loading ? undefined : 'Mostrar todas as plataformas'}
            onAction={
              loading
                ? undefined
                : () => {
                    setPlatformFilter('all');
                    setSearch('');
                  }
            }
          />
        )}
      </Panel>
    </div>
  );
}

function GamingStatCell({ label, value, detail }: { label: string; value: string; detail: string }) {
  const isUnavailable = value === UNAVAILABLE;
  const displayValue = isUnavailable ? '—' : value;
  const displayDetail = isUnavailable ? UNAVAILABLE : detail;
  return (
    <div className="px-4 py-3.5 flex flex-col gap-1.5 min-w-0">
      <div className="text-[11.5px] font-medium text-[var(--text-secondary)] truncate">{label}</div>
      <div className="cs-display text-[22px] leading-tight font-semibold text-[var(--text-primary)] truncate">
        {displayValue}
      </div>
      <div
        className={`text-[11.5px] tabular-nums truncate ${
          isUnavailable ? 'text-[var(--text-muted)]' : 'text-[var(--text-secondary)]'
        }`}
        title={displayDetail}
      >
        {displayDetail}
      </div>
    </div>
  );
}
