import { useEffect, useState } from 'react';
import { FolderOpen, RefreshCw, RotateCcw } from 'lucide-react';
import {
  ACCENT_PALETTE,
  HISTORY_POINTS_OPTIONS,
  MONITOR_INTERVALS_MS
} from '@shared/constants/app';
import type { SelfProfileReport } from '@shared/types/self-profile';
import { TelemetryChart } from '@renderer/components/TelemetryChart';
import { Button, Panel, Switch } from '@renderer/components/ui';
import { formatBytes, formatPercent, formatTimeShort } from '@renderer/lib/format';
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
    <div className="flex flex-col gap-[var(--space-panel-gap)]">
      <Panel title="Aparência" className="space-y-4">
        <div className="flex items-center justify-between gap-4 flex-wrap">
          <div>
            <div className="text-[12.5px] font-medium text-[var(--text-primary)]">Tema da interface</div>
            <div className="text-[11px] text-[var(--text-secondary)]">
              Tema escuro como padrão; tema claro opcional.
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            {(['dark', 'light', 'system'] as const).map((t) => (
              <Button
                key={t}
                size="sm"
                variant={settings.theme === t ? 'secondary' : 'ghost'}
                aria-pressed={settings.theme === t}
                onClick={() => void updateSettings({ theme: t })}
                className={settings.theme === t ? 'border border-[var(--accent-border)] text-[var(--accent)]' : ''}
              >
                {t === 'dark' ? 'Escuro' : t === 'light' ? 'Claro' : 'Sistema'}
              </Button>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-between gap-4 flex-wrap">
          <div>
            <div className="text-[12.5px] font-medium text-[var(--text-primary)]">Cor de destaque</div>
            <div className="text-[11px] text-[var(--text-secondary)]">
              Personaliza foco, links e destaques de interação (sem colidir com cores de risco).
            </div>
          </div>
          <div className="flex items-center gap-1.5 flex-wrap">
            {ACCENT_PALETTE.map((c) => {
              const active = settings.accent.toLowerCase() === c.value.toLowerCase();
              return (
                <Button
                  key={c.id}
                  size="sm"
                  variant={active ? 'secondary' : 'ghost'}
                  aria-pressed={active}
                  onClick={() => void updateSettings({ accent: c.value })}
                  icon={
                    <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
                      <circle cx="6" cy="6" r="5" fill={c.value} />
                    </svg>
                  }
                  className={active ? 'border border-[var(--accent-border)]' : ''}
                >
                  {c.label}
                </Button>
              );
            })}
          </div>
        </div>

        <Switch
          label="Reduzir animações"
          description="Minimiza transições visuais na interface."
          checked={settings.reducedMotion}
          onChange={(v) => void updateSettings({ reducedMotion: v })}
        />
      </Panel>

      <Panel title="Monitoramento em tempo real" className="space-y-4">
        <div className="flex items-center justify-between gap-4 flex-wrap">
          <div>
            <div className="text-[12.5px] font-medium text-[var(--text-primary)]">Intervalo de atualização</div>
            <div className="text-[11px] text-[var(--text-secondary)]">
              Intervalos maiores consomem menos CPU em segundo plano.
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            {MONITOR_INTERVALS_MS.map((ms) => (
              <Button
                key={ms}
                size="sm"
                variant={settings.monitorIntervalMs === ms ? 'secondary' : 'ghost'}
                aria-pressed={settings.monitorIntervalMs === ms}
                onClick={() => void updateSettings({ monitorIntervalMs: ms })}
                className={`tabular-nums ${
                  settings.monitorIntervalMs === ms ? 'border border-[var(--accent-border)] text-[var(--accent)]' : ''
                }`}
              >
                {ms < 1000 ? `${ms}ms` : `${ms / 1000}s`}
              </Button>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-between gap-4 flex-wrap">
          <div>
            <div className="text-[12.5px] font-medium text-[var(--text-primary)]">
              Pontos no histórico dos gráficos
            </div>
            <div className="text-[11px] text-[var(--text-secondary)]">
              Quantidade de amostras mantidas em memória.
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            {HISTORY_POINTS_OPTIONS.map((pts) => (
              <Button
                key={pts}
                size="sm"
                variant={settings.historyPoints === pts ? 'secondary' : 'ghost'}
                aria-pressed={settings.historyPoints === pts}
                onClick={() => void updateSettings({ historyPoints: pts })}
                className={`tabular-nums ${
                  settings.historyPoints === pts ? 'border border-[var(--accent-border)] text-[var(--accent)]' : ''
                }`}
              >
                {pts}
              </Button>
            ))}
          </div>
        </div>
      </Panel>

      <Panel title="Sistema e bandeja" className="space-y-4">
        <Switch
          label="Minimizar para a bandeja ao fechar"
          description="Mantém o CoreShift acessível no ícone da bandeja do Windows."
          checked={settings.closeToTray}
          onChange={(v) => void updateSettings({ closeToTray: v })}
        />

        <Switch
          label="Iniciar com o Windows"
          description="Opcional. O CoreShift não aplica otimizações automaticamente ao iniciar."
          checked={Boolean(appInfo?.autostart)}
          onChange={(v) => void setAutostart(v)}
        />

        <Switch
          label="Iniciar minimizado na bandeja"
          description="Quando aberto automaticamente com o Windows, inicia oculto na bandeja."
          checked={settings.startMinimized}
          onChange={(v) => void updateSettings({ startMinimized: v })}
        />

        <Switch
          label="Alertas em segundo plano"
          description="Exibe notificações do Windows para regras persistentes em Diagnóstico > Alertas locais."
          checked={settings.backgroundAlertsEnabled}
          onChange={(v) => void updateSettings({ backgroundAlertsEnabled: v })}
        />
      </Panel>

      <Panel
        title="Perfil de desempenho do próprio CoreShift"
        description={`Total atual: ${formatBytes(totalAppRamBytes)} RAM (Principal: ${formatBytes(
          mainProcRamBytes
        )} • Auxiliares: ${formatBytes(helpersRamBytes)}) • ${formatPercent(totalAppCpu, 1)} CPU (${metrics.length} processos)`}
        actions={
          <div className="flex items-center gap-2 flex-wrap">
            <Button size="sm" variant="secondary" icon={<RefreshCw className="w-3.5 h-3.5" />} onClick={loadProfile}>
              Medir agora
            </Button>
            <Button
              size="sm"
              variant="secondary"
              icon={<RotateCcw className="w-3.5 h-3.5" />}
              onClick={resetProfile}
            >
              Reiniciar medição
            </Button>
            <Button
              size="sm"
              variant="secondary"
              icon={<FolderOpen className="w-3.5 h-3.5" />}
              onClick={() => void window.coreshift.app.openLogsFolder()}
            >
              Abrir logs
            </Button>
          </div>
        }
        className="space-y-4"
      >
        {profile && (
          <div className="space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-[12.5px]">
              <div className="p-3 rounded-[var(--radius-control)] bg-[var(--bg-elevated)] border border-[var(--border-subtle)] space-y-1">
                <div className="font-semibold text-[var(--text-primary)]">Janela aberta (visível)</div>
                <div className="tabular-nums text-[var(--text-secondary)]">
                  {profile.comparison.visible.samples > 0
                    ? `RAM média: ${profile.comparison.visible.avgRamMB} MB (pico ${profile.comparison.visible.peakRamMB} MB) • CPU média: ${profile.comparison.visible.avgCpuPct}% • ${profile.comparison.visible.samples} amostras (${profile.comparison.visible.durationSec}s)`
                    : 'Sem amostras ainda'}
                </div>
              </div>
              <div className="p-3 rounded-[var(--radius-control)] bg-[var(--bg-elevated)] border border-[var(--border-subtle)] space-y-1">
                <div className="font-semibold text-[var(--text-primary)]">Janela minimizada / oculta</div>
                <div className="tabular-nums text-[var(--text-secondary)]">
                  {profile.comparison.hidden.samples > 0
                    ? `RAM média: ${profile.comparison.hidden.avgRamMB} MB (pico ${profile.comparison.hidden.peakRamMB} MB) • CPU média: ${profile.comparison.hidden.avgCpuPct}% • ${profile.comparison.hidden.samples} amostras (${profile.comparison.hidden.durationSec}s)`
                    : 'Minimize ou oculte o CoreShift para coletar comparação'}
                </div>
              </div>
            </div>

            <div className="text-[11px] text-[var(--text-muted)]">
              {profile.comparison.note} Coletas que excederam o intervalo configurado:{' '}
              <strong className="tabular-nums text-[var(--text-primary)]">{profile.exceededCount}</strong> • Retenção:{' '}
              {profile.retentionLimits.maxProfileSamples} amostras / {profile.retentionLimits.maxLogEntries} logs /{' '}
              {profile.retentionLimits.maxAlertEvents} alertas.
            </div>

            {profileChartData.length >= 2 && (
              <TelemetryChart
                title="Histórico de consumo do CoreShift"
                subtitle="RAM total (MB) dos processos do CoreShift nesta sessão"
                data={profileChartData}
                series={[{ key: 'ramMB', label: 'RAM CoreShift (MB)', color: 'var(--accent)' }]}
                yDomain={['auto', 'auto']}
                unit=" MB"
                height={145}
              />
            )}
          </div>
        )}

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-[12.5px]">
          <MetaBox label="Versão" value={appInfo?.version ?? '—'} />
          <MetaBox label="Electron" value={appInfo?.electron ?? '—'} />
          <MetaBox label="Node.js" value={appInfo?.node ?? '—'} />
          <MetaBox label="SQLite local" value={appInfo?.databaseAvailable ? 'Ativo' : 'Indisponível'} />
        </div>
      </Panel>
    </div>
  );
}

function MetaBox({ label, value }: { label: string; value: string }) {
  return (
    <div className="p-2.5 rounded-[var(--radius-control)] bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
      <div className="text-[11px] text-[var(--text-muted)]">{label}</div>
      <div className="tabular-nums font-medium mt-0.5 text-[var(--text-primary)]">{value}</div>
    </div>
  );
}
