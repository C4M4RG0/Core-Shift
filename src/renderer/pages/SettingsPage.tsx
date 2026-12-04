import { useEffect, useState } from 'react';
import { FolderOpen, RefreshCw, RotateCcw } from 'lucide-react';
import {
  ACCENT_PALETTE,
  HISTORY_POINTS_OPTIONS,
  MONITOR_INTERVALS_MS
} from '@shared/constants/app';
import type { SelfProfileReport } from '@shared/types/self-profile';
import { TelemetryChart } from '@renderer/components/TelemetryChart';
import { formatBytes, formatTimeShort } from '@renderer/lib/format';
import { useAppStore } from '@renderer/stores/useAppStore';

export function SettingsPage() {
  const settings = useAppStore((s) => s.settings);
  const appInfo = useAppStore((s) => s.appInfo);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const setAutostart = useAppStore((s) => s.setAutostart);

  const [profile, setProfile] = useState<SelfProfileReport | null>(null);

  const loadProfile = () => {
    void window.coreshift.app.selfProfile().then(setProfile).catch(() => {});
  };

  const resetProfile = () => {
    void window.coreshift.app.resetSelfProfile().then(setProfile).catch(() => {});
  };

  useEffect(() => {
    loadProfile();
    const timer = setInterval(loadProfile, 5000);
    return () => clearInterval(timer);
  }, []);

  const metrics = profile?.currentProcesses ?? [];
  const totalAppRamBytes = metrics.reduce((acc, m) => acc + m.workingSetKB * 1024, 0);
  const totalAppCpu = metrics.reduce((acc, m) => acc + m.cpuPct, 0);
  const mainProcRamBytes = metrics
    .filter((m) => m.type === 'Browser')
    .reduce((acc, m) => acc + m.workingSetKB * 1024, 0);
  const helpersRamBytes = Math.max(0, totalAppRamBytes - mainProcRamBytes);

  const profileChartData = (profile?.history ?? []).map((h) => ({
    label: formatTimeShort(h.ts),
    ramMB: Math.round((h.totalRamKB / 1024) * 10) / 10,
    cpuPct: h.totalCpuPct
  }));

  return (
    <div className="space-y-5 max-w-[1000px] mx-auto">
      {/* Aparência */}
      <section className="card p-4 space-y-4">
        <h3 className="text-sm font-semibold">Aparência</h3>

        <div className="flex items-center justify-between gap-4 flex-wrap">
          <div>
            <div className="text-xs font-medium">Tema da interface</div>
            <div className="text-[11px] text-[var(--text-secondary)]">
              Tema escuro como padrão; tema claro opcional.
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            {(['dark', 'light', 'system'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => void updateSettings({ theme: t })}
                className="px-3 py-1.5 rounded-lg text-xs border cursor-pointer"
                style={{
                  backgroundColor: settings.theme === t ? 'var(--accent-soft)' : 'var(--bg-elevated)',
                  borderColor: settings.theme === t ? 'var(--accent-border)' : 'var(--border-subtle)',
                  color: settings.theme === t ? 'var(--accent)' : 'var(--text-primary)'
                }}
              >
                {t === 'dark' ? 'Escuro' : t === 'light' ? 'Claro' : 'Sistema'}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-between gap-4 flex-wrap">
          <div>
            <div className="text-xs font-medium">Cor de destaque</div>
            <div className="text-[11px] text-[var(--text-secondary)]">
              Personaliza indicadores, gráficos e item ativo do menu.
            </div>
          </div>
          <div className="flex items-center gap-2">
            {ACCENT_PALETTE.map((c) => {
              const active = settings.accent.toLowerCase() === c.value.toLowerCase();
              return (
                <button
                  key={c.id}
                  type="button"
                  title={c.label}
                  onClick={() => void updateSettings({ accent: c.value })}
                  className="w-6 h-6 rounded-full cursor-pointer transition-transform"
                  style={{
                    backgroundColor: c.value,
                    outline: active ? '2px solid var(--text-primary)' : 'none',
                    outlineOffset: 2
                  }}
                />
              );
            })}
          </div>
        </div>

        <ToggleRow
          title="Reduzir animações"
          description="Minimiza transições visuais na interface."
          checked={settings.reducedMotion}
          onChange={(v) => void updateSettings({ reducedMotion: v })}
        />
      </section>

      {/* Monitoramento */}
      <section className="card p-4 space-y-4">
        <h3 className="text-sm font-semibold">Monitoramento em tempo real</h3>

        <div className="flex items-center justify-between gap-4 flex-wrap">
          <div>
            <div className="text-xs font-medium">Intervalo de atualização</div>
            <div className="text-[11px] text-[var(--text-secondary)]">
              Intervalos maiores consomem menos CPU em segundo plano.
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            {MONITOR_INTERVALS_MS.map((ms) => (
              <button
                key={ms}
                type="button"
                onClick={() => void updateSettings({ monitorIntervalMs: ms })}
                className="px-2.5 py-1 rounded-lg text-xs mono-num border cursor-pointer"
                style={{
                  backgroundColor: settings.monitorIntervalMs === ms ? 'var(--accent-soft)' : 'var(--bg-elevated)',
                  borderColor: settings.monitorIntervalMs === ms ? 'var(--accent-border)' : 'var(--border-subtle)',
                  color: settings.monitorIntervalMs === ms ? 'var(--accent)' : 'var(--text-primary)'
                }}
              >
                {ms < 1000 ? `${ms}ms` : `${ms / 1000}s`}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-between gap-4 flex-wrap">
          <div>
            <div className="text-xs font-medium">Pontos no histórico dos gráficos</div>
            <div className="text-[11px] text-[var(--text-secondary)]">
              Quantidade de amostras mantidas em memória.
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            {HISTORY_POINTS_OPTIONS.map((pts) => (
              <button
                key={pts}
                type="button"
                onClick={() => void updateSettings({ historyPoints: pts })}
                className="px-2.5 py-1 rounded-lg text-xs mono-num border cursor-pointer"
                style={{
                  backgroundColor: settings.historyPoints === pts ? 'var(--accent-soft)' : 'var(--bg-elevated)',
                  borderColor: settings.historyPoints === pts ? 'var(--accent-border)' : 'var(--border-subtle)',
                  color: settings.historyPoints === pts ? 'var(--accent)' : 'var(--text-primary)'
                }}
              >
                {pts}
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* Comportamento desktop */}
      <section className="card p-4 space-y-4">
        <h3 className="text-sm font-semibold">Sistema e bandeja</h3>

        <ToggleRow
          title="Minimizar para a bandeja ao fechar"
          description="Mantém o CoreShift acessível no ícone da bandeja do Windows."
          checked={settings.closeToTray}
          onChange={(v) => void updateSettings({ closeToTray: v })}
        />

        <ToggleRow
          title="Iniciar com o Windows"
          description="Opcional. O CoreShift não aplica otimizações automaticamente ao iniciar."
          checked={Boolean(appInfo?.autostart)}
          onChange={(v) => void setAutostart(v)}
        />

        <ToggleRow
          title="Iniciar minimizado na bandeja"
          description="Quando aberto automaticamente com o Windows, inicia oculto na bandeja."
          checked={settings.startMinimized}
          onChange={(v) => void updateSettings({ startMinimized: v })}
        />

        <ToggleRow
          title="Alertas em segundo plano"
          description="Exibe notificações do Windows para regras persistentes em Diagnóstico > Alertas locais."
          checked={settings.backgroundAlertsEnabled}
          onChange={(v) => void updateSettings({ backgroundAlertsEnabled: v })}
        />
      </section>

      {/* Perfil de desempenho do próprio CoreShift & Sobre */}
      <section className="card p-4 space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div>
            <h3 className="text-sm font-semibold">Perfil de desempenho do próprio CoreShift</h3>
            <p className="text-[11px] text-[var(--text-secondary)]">
              Total atual: {formatBytes(totalAppRamBytes)} RAM (Principal: {formatBytes(mainProcRamBytes)} • Auxiliares:{' '}
              {formatBytes(helpersRamBytes)}) • {totalAppCpu.toFixed(1)}% CPU ({metrics.length} processos)
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={loadProfile}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs border border-[var(--border-subtle)] bg-[var(--bg-elevated)] cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Medir
            </button>
            <button
              type="button"
              onClick={resetProfile}
              title="Reiniciar histórico para comparar após trocar o intervalo de atualização"
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs border border-[var(--border-subtle)] bg-[var(--bg-elevated)] cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reiniciar medição
            </button>
            <button
              type="button"
              onClick={() => void window.coreshift.app.openLogsFolder()}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs border border-[var(--border-subtle)] bg-[var(--bg-elevated)] cursor-pointer"
            >
              <FolderOpen className="w-3.5 h-3.5" />
              Pasta de logs
            </button>
          </div>
        </div>

        {/* Comparação janela aberta vs oculta/minimizada */}
        {profile && (
          <div className="space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              <div className="card-elevated p-3 space-y-1">
                <div className="font-semibold">Janela aberta (visível)</div>
                <div className="mono-num text-[var(--text-secondary)]">
                  {profile.comparison.visible.samples > 0
                    ? `RAM média: ${profile.comparison.visible.avgRamMB} MB (pico ${profile.comparison.visible.peakRamMB} MB) • CPU média: ${profile.comparison.visible.avgCpuPct}% • ${profile.comparison.visible.samples} amostras (${profile.comparison.visible.durationSec}s)`
                    : 'Sem amostras ainda'}
                </div>
              </div>
              <div className="card-elevated p-3 space-y-1">
                <div className="font-semibold">Janela minimizada / oculta</div>
                <div className="mono-num text-[var(--text-secondary)]">
                  {profile.comparison.hidden.samples > 0
                    ? `RAM média: ${profile.comparison.hidden.avgRamMB} MB (pico ${profile.comparison.hidden.peakRamMB} MB) • CPU média: ${profile.comparison.hidden.avgCpuPct}% • ${profile.comparison.hidden.samples} amostras (${profile.comparison.hidden.durationSec}s)`
                    : 'Minimize ou oculte o CoreShift para coletar comparação'}
                </div>
              </div>
            </div>

            <div className="text-[11px] text-[var(--text-muted)]">
              {profile.comparison.note} Coletas que excederam o intervalo configurado:{' '}
              <strong className="mono-num text-[var(--text-primary)]">{profile.exceededCount}</strong> • Retenção:{' '}
              {profile.retentionLimits.maxProfileSamples} amostras / {profile.retentionLimits.maxLogEntries} logs /{' '}
              {profile.retentionLimits.maxAlertEvents} alertas.
            </div>

            {profileChartData.length >= 2 && (
              <TelemetryChart
                title="Histórico de consumo do CoreShift"
                subtitle="RAM total (MB) dos processos do CoreShift nesta sessão"
                data={profileChartData}
                series={[{ key: 'ramMB', label: 'RAM CoreShift (MB)', color: settings.accent }]}
                yDomain={['auto', 'auto']}
                unit=" MB"
                height={145}
              />
            )}
          </div>
        )}

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
          <MetaBox label="Versão" value={appInfo?.version ?? '0.1.0'} />
          <MetaBox label="Electron" value={appInfo?.electron ?? '—'} />
          <MetaBox label="Node.js" value={appInfo?.node ?? '—'} />
          <MetaBox label="SQLite local" value={appInfo?.databaseAvailable ? 'Ativo' : 'Indisponível'} />
        </div>
      </section>
    </div>
  );
}

function ToggleRow({
  title,
  description,
  checked,
  onChange
}: {
  title: string;
  description: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-4">
      <div>
        <div className="text-xs font-medium">{title}</div>
        <div className="text-[11px] text-[var(--text-secondary)]">{description}</div>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className="w-10 h-5 rounded-full p-0.5 transition-colors cursor-pointer shrink-0"
        style={{ backgroundColor: checked ? 'var(--accent)' : 'var(--bg-elevated)' }}
      >
        <span
          className="block w-4 h-4 rounded-full bg-white transition-transform"
          style={{ transform: checked ? 'translateX(20px)' : 'translateX(0)' }}
        />
      </button>
    </div>
  );
}

function MetaBox({ label, value }: { label: string; value: string }) {
  return (
    <div className="card-elevated p-2.5">
      <div className="text-[10px] text-[var(--text-muted)]">{label}</div>
      <div className="mono-num font-medium mt-0.5">{value}</div>
    </div>
  );
}
