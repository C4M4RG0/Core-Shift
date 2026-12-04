import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Gamepad2,
  Monitor,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  Zap
} from 'lucide-react';
import { analyzeBottleneck } from '@shared/lib/bottleneck';
import type {
  DetectedGame,
  GamePlatform,
  GamingStatusReport,
  GpuPreferenceMode
} from '@shared/types/gaming';
import { MetricCard } from '@renderer/components/MetricCard';
import { useAppStore } from '@renderer/stores/useAppStore';
import { formatPercent, UNAVAILABLE } from '@renderer/lib/format';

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

  // Editor de perfil por jogo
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
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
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
      await window.coreshift.gaming.setPowerPlan(guid);
      setNotice('Plano de energia ativado. Você pode restaurar o plano anterior a qualquer momento.');
      await loadStatus();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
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
      setNotice('Plano de energia anterior restaurado com sucesso.');
      await loadStatus();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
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
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSavingProfile(false);
    }
  };

  const handleDeleteProfile = async (game: DetectedGame) => {
    setError(null);
    setNotice(null);
    try {
      await window.coreshift.gaming.deleteProfile(game.id);
      if (editing?.id === game.id) setEditing(null);
      setNotice(`Perfil salvo removido para ${game.name}.`);
      await loadStatus();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const bottleneckColor =
    bottleneck.status === 'memory-pressure' || bottleneck.status === 'cpu-bound'
      ? 'var(--warning)'
      : bottleneck.status === 'gpu-bound' || bottleneck.status === 'balanced'
        ? 'var(--success)'
        : 'var(--text-secondary)';

  return (
    <div className="space-y-5 max-w-[1440px] mx-auto">
      {/* Cabeçalho */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h2 className="text-base font-semibold flex items-center gap-2">
            <Gamepad2 className="w-4 h-4 text-[var(--accent)]" />
            Modo Gaming &amp; Perfis por Jogo
          </h2>
          <p className="text-xs text-[var(--text-secondary)]">
            Detecção local nas 7 plataformas, preferência oficial de GPU do Windows e troca reversível de planos de energia.
          </p>
        </div>

        <div className="flex items-center gap-2 text-xs">
          <button
            type="button"
            onClick={() => setRoute('optimizations')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] cursor-pointer hover:border-[var(--accent)]"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            Ajustar Modo de Jogo / HAGS
          </button>
          <button
            type="button"
            onClick={() => void loadStatus()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Reescanear jogos
          </button>
        </div>
      </div>

      {/* Aviso de integridade e anticheat */}
      <div className="card p-3 flex items-start gap-2.5 text-xs text-[var(--text-secondary)]">
        <ShieldCheck className="w-4 h-4 text-[var(--success)] shrink-0 mt-0.5" />
        <div>
          <span className="font-medium text-[var(--text-primary)]">Operação 100% segura para jogos online:</span> o CoreShift
          nunca modifica arquivos protegidos de jogos, executáveis ou sistemas anticheat. A preferência de GPU usa apenas o
          registro oficial do Windows (DirectX UserGpuPreferences).
        </div>
      </div>

      {error && <div className="card p-3 text-xs text-[var(--danger)] border-[var(--danger)]">{error}</div>}
      {notice && (
        <div className="card p-3 text-xs text-[var(--success)] border-[var(--success)] flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* Cards de status do Windows Gaming */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <MetricCard
          label="Modo de Jogo (Windows)"
          value={boolLabel(report?.gameModeEnabled ?? null)}
          sublabel="HKCU\\SOFTWARE\\Microsoft\\GameBar"
          icon={<Gamepad2 className="w-4 h-4" />}
        />
        <MetricCard
          label="Agendamento de GPU (HAGS)"
          value={boolLabel(report?.hagsEnabled ?? null)}
          sublabel="Hardware-Accelerated GPU Scheduling"
          icon={<Monitor className="w-4 h-4" />}
        />
        <MetricCard
          label="Captura em segundo plano (Game DVR)"
          value={boolLabel(report?.gameDvrEnabled ?? null)}
          sublabel="System\\GameConfigStore"
          icon={<Activity className="w-4 h-4" />}
        />
        <MetricCard
          label="Jogos detectados"
          value={report ? String(report.games.length) : '—'}
          sublabel="Steam, Epic, Xbox, GOG, EA, Ubisoft, Battle.net"
          icon={<Gamepad2 className="w-4 h-4" />}
        />
      </div>

      {/* Planos de energia + Diagnóstico de gargalo ao vivo */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Planos de energia */}
        <div className="card p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Zap className="w-4 h-4 text-[var(--accent)]" />
              <h3 className="text-sm font-semibold">Planos de Energia do Windows</h3>
            </div>
            {report?.previousPowerPlanGuid && (
              <button
                type="button"
                onClick={() => void handleRestorePlan()}
                disabled={busyPlan}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs border border-[var(--accent)] text-[var(--accent)] cursor-pointer disabled:opacity-50"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Restaurar plano anterior
              </button>
            )}
          </div>

          <p className="text-xs text-[var(--text-secondary)]">
            Alterne o plano de energia ativo antes de jogar. O CoreShift memoriza o plano anterior desta sessão para restauração em 1 clique.
          </p>

          {report && report.powerPlans.length > 0 ? (
            <div className="space-y-2">
              {report.powerPlans.map((plan) => (
                <div
                  key={plan.guid}
                  className="flex items-center justify-between gap-3 p-2.5 rounded-lg border"
                  style={{
                    borderColor: plan.active ? 'var(--accent)' : 'var(--border-subtle)',
                    backgroundColor: plan.active ? 'var(--accent-soft)' : 'var(--bg-elevated)'
                  }}
                >
                  <div className="min-w-0">
                    <div className="text-xs font-medium truncate">{plan.name}</div>
                    <div className="text-[11px] text-[var(--text-muted)] mono-num truncate">{plan.guid}</div>
                  </div>
                  {plan.active ? (
                    <span className="text-[11px] font-medium px-2 py-0.5 rounded bg-[var(--accent)] text-white shrink-0">
                      Ativo
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void handleSelectPlan(plan.guid)}
                      disabled={busyPlan}
                      className="text-xs px-2.5 py-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--accent)] cursor-pointer shrink-0 disabled:opacity-50"
                    >
                      Ativar
                    </button>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <div className="text-xs text-[var(--text-muted)] py-4 text-center">
              {loading ? 'Consultando planos de energia via powercfg...' : 'Nenhum plano de energia retornado pelo Windows.'}
            </div>
          )}
        </div>

        {/* Diagnóstico de gargalo ao vivo */}
        <div className="card p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Cpu className="w-4 h-4 text-[var(--accent)]" />
              <h3 className="text-sm font-semibold">Telemetria ao Vivo &amp; Diagnóstico de Gargalos</h3>
            </div>
            <span className="text-[11px] text-[var(--text-muted)] mono-num">
              {bottleneck.samplesUsed} amostras
            </span>
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            <div className="p-2.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
              <div className="text-[11px] text-[var(--text-muted)]">CPU atual</div>
              <div className="text-base font-semibold mono-num">
                {latestSample ? formatPercent(latestSample.cpu.usagePct) : UNAVAILABLE}
              </div>
              <div className="text-[11px] text-[var(--text-secondary)] mono-num">
                Média: {bottleneck.avgCpuPct !== null ? formatPercent(bottleneck.avgCpuPct) : '—'}
              </div>
            </div>
            <div className="p-2.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
              <div className="text-[11px] text-[var(--text-muted)]">GPU atual</div>
              <div className="text-base font-semibold mono-num">
                {latestSample?.gpu.usagePct !== null && latestSample?.gpu.usagePct !== undefined
                  ? formatPercent(latestSample.gpu.usagePct)
                  : UNAVAILABLE}
              </div>
              <div className="text-[11px] text-[var(--text-secondary)] mono-num">
                Média: {bottleneck.avgGpuPct !== null ? formatPercent(bottleneck.avgGpuPct) : '—'}
              </div>
            </div>
            <div className="p-2.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
              <div className="text-[11px] text-[var(--text-muted)]">RAM atual</div>
              <div className="text-base font-semibold mono-num">
                {latestRamPct !== null ? formatPercent(latestRamPct) : UNAVAILABLE}
              </div>
              <div className="text-[11px] text-[var(--text-secondary)] mono-num">
                Média: {bottleneck.avgRamPct !== null ? formatPercent(bottleneck.avgRamPct) : '—'}
              </div>
            </div>
          </div>

          <div
            className="p-3 rounded-lg border text-xs space-y-1"
            style={{ borderColor: bottleneckColor, backgroundColor: 'var(--bg-elevated)' }}
          >
            <div className="font-semibold flex items-center gap-1.5" style={{ color: bottleneckColor }}>
              {bottleneck.status === 'memory-pressure' || bottleneck.status === 'cpu-bound' ? (
                <AlertTriangle className="w-3.5 h-3.5" />
              ) : (
                <Activity className="w-3.5 h-3.5" />
              )}
              {bottleneck.headline}
            </div>
            <p className="text-[var(--text-secondary)]">{bottleneck.detail}</p>
          </div>
        </div>
      </div>

      {/* Biblioteca de jogos detectados */}
      <div className="card p-4 space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div>
            <h3 className="text-sm font-semibold">Biblioteca de Jogos Detectados</h3>
            <p className="text-xs text-[var(--text-secondary)]">
              Configure a preferência oficial de GPU do Windows e o perfil por jogo sem alterar arquivos do jogo.
            </p>
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar jogo ou pasta..."
              className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] focus:outline-none focus:border-[var(--accent)]"
            />
          </div>
        </div>

        {/* Filtros de plataforma */}
        <div className="flex items-center gap-1.5 flex-wrap text-xs">
          <button
            type="button"
            onClick={() => setPlatformFilter('all')}
            className="px-2.5 py-1 rounded-md border cursor-pointer"
            style={{
              borderColor: platformFilter === 'all' ? 'var(--accent)' : 'var(--border-subtle)',
              backgroundColor: platformFilter === 'all' ? 'var(--accent-soft)' : 'transparent',
              color: platformFilter === 'all' ? 'var(--accent)' : 'var(--text-secondary)'
            }}
          >
            Todas ({report?.games.length ?? 0})
          </button>
          {(report?.platformsScanned ?? []).map((p) => (
            <button
              key={p.platform}
              type="button"
              onClick={() => setPlatformFilter(p.platform)}
              className="px-2.5 py-1 rounded-md border cursor-pointer"
              style={{
                borderColor: platformFilter === p.platform ? 'var(--accent)' : 'var(--border-subtle)',
                backgroundColor: platformFilter === p.platform ? 'var(--accent-soft)' : 'transparent',
                color: platformFilter === p.platform ? 'var(--accent)' : 'var(--text-secondary)'
              }}
            >
              {PLATFORM_LABELS[p.platform]} ({p.count})
            </button>
          ))}
        </div>

        {/* Editor de perfil inline */}
        {editing && (
          <div className="p-4 rounded-xl border border-[var(--accent)] bg-[var(--bg-elevated)] space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-xs font-semibold">Perfil: {editing.name}</div>
                <div className="text-[11px] text-[var(--text-muted)]">
                  Plataforma: {PLATFORM_LABELS[editing.platform]} • ID: {editing.id}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                Fechar
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              <label className="space-y-1">
                <span className="text-[var(--text-secondary)]">Preferência de GPU (Windows DirectX)</span>
                <select
                  value={editGpuPref}
                  onChange={(e) => setEditGpuPref(e.target.value as GpuPreferenceMode)}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)]"
                >
                  <option value="default">{GPU_PREF_LABELS.default}</option>
                  <option value="high-performance">{GPU_PREF_LABELS['high-performance']}</option>
                  <option value="power-saving">{GPU_PREF_LABELS['power-saving']}</option>
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-[var(--text-secondary)]">Plano de energia preferido (opcional)</span>
                <select
                  value={editPowerPlan}
                  onChange={(e) => setEditPowerPlan(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)]"
                >
                  <option value="">Manter plano atual</option>
                  {(report?.powerPlans ?? []).map((p) => (
                    <option key={p.guid} value={p.guid}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1 md:col-span-2">
                <span className="text-[var(--text-secondary)]">
                  Caminho do executável (.exe) — necessário para gravar a preferência de GPU no Windows
                </span>
                <input
                  type="text"
                  value={editExe}
                  onChange={(e) => setEditExe(e.target.value)}
                  placeholder="Ex.: C:\Program Files (x86)\Steam\steamapps\common\Jogo\jogo.exe"
                  className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] mono-num"
                />
              </label>

              <label className="space-y-1 md:col-span-2">
                <span className="text-[var(--text-secondary)]">Anotações pessoais (opcional)</span>
                <input
                  type="text"
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  placeholder="Ex.: Limitar FPS a 144 no painel da GPU, DLSS Qualidade..."
                  className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)]"
                />
              </label>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              {editing.profile && (
                <button
                  type="button"
                  onClick={() => void handleDeleteProfile(editing)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs border border-[var(--danger)] text-[var(--danger)] cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Remover perfil
                </button>
              )}
              <button
                type="button"
                onClick={() => void handleSaveProfile()}
                disabled={savingProfile}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs bg-[var(--accent)] text-white cursor-pointer disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" />
                {savingProfile ? 'Salvando...' : 'Salvar perfil'}
              </button>
            </div>
          </div>
        )}

        {/* Lista de jogos */}
        {filteredGames.length > 0 ? (
          <div className="divide-y divide-[var(--border-subtle)]">
            {filteredGames.map((game) => (
              <div key={game.id} className="py-3 flex items-center justify-between gap-4 flex-wrap">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-semibold">{game.name}</span>
                    <span className="text-[11px] px-2 py-0.5 rounded bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[var(--text-secondary)]">
                      {PLATFORM_LABELS[game.platform]}
                    </span>
                    {game.gpuPreference !== 'default' && (
                      <span className="text-[11px] px-2 py-0.5 rounded bg-[var(--accent-soft)] text-[var(--accent)]">
                        GPU: {GPU_PREF_LABELS[game.gpuPreference]}
                      </span>
                    )}
                    {game.profile && (
                      <span className="text-[11px] px-2 py-0.5 rounded bg-[var(--bg-elevated)] text-[var(--success)]">
                        Perfil salvo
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

                <div className="flex items-center gap-2 shrink-0">
                  {game.profile?.preferredPowerPlanGuid && (
                    <button
                      type="button"
                      onClick={() => void handleSelectPlan(game.profile!.preferredPowerPlanGuid!)}
                      disabled={busyPlan}
                      className="text-xs px-2.5 py-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:border-[var(--accent)] cursor-pointer"
                    >
                      Aplicar plano
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => openEditor(game)}
                    className="text-xs px-2.5 py-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--accent)] cursor-pointer"
                  >
                    Configurar perfil
                  </button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="py-8 text-center text-xs text-[var(--text-muted)]">
            {loading
              ? 'Escaneando bibliotecas locais (Steam, Epic, Xbox, GOG, EA, Ubisoft, Battle.net)...'
              : 'Nenhum jogo detectado para o filtro atual.'}
          </div>
        )}
      </div>
    </div>
  );
}
