import { useEffect, useState } from 'react';
import { Bell, Plus, RefreshCw, Trash2 } from 'lucide-react';
import type {
  AlertMetricKind,
  AlertRuntimeState,
  AlertsSnapshot
} from '@shared/types/alerts';
import { formatDateTime } from '@renderer/lib/format';
import { useAppStore } from '@renderer/stores/useAppStore';

const METRIC_LABELS: Record<AlertMetricKind, { label: string; unit: string; hint: string }> = {
  memory_pct: { label: 'Uso de memória RAM (%)', unit: '%', hint: 'Dispara quando RAM >= limite' },
  cpu_pct: { label: 'Uso de CPU (%)', unit: '%', hint: 'Dispara quando CPU >= limite' },
  disk_free_gb: { label: 'Espaço livre em disco (GB)', unit: 'GB', hint: 'Dispara quando espaço livre <= limite' },
  thermal_c: { label: 'Temperatura ACPI (°C)', unit: '°C', hint: 'Dispara quando temperatura >= limite' },
  reliability_failures: {
    label: 'Falhas do Windows em 24h',
    unit: 'eventos',
    hint: 'Dispara quando total de falhas >= limite'
  }
};

const STATE_STYLE: Record<AlertRuntimeState, { label: string; bg: string; color: string }> = {
  ok: { label: 'Normal', bg: 'rgba(52, 211, 153, 0.14)', color: '#34d399' },
  pending: { label: 'Aguardando duração', bg: 'rgba(245, 165, 36, 0.16)', color: '#f5a524' },
  firing: { label: 'Disparado', bg: 'rgba(244, 63, 94, 0.16)', color: '#f43f5e' },
  'sensor-unavailable': { label: 'Sensor indisponível', bg: 'rgba(148, 163, 184, 0.16)', color: 'var(--text-secondary)' },
  disabled: { label: 'Desativada', bg: 'rgba(148, 163, 184, 0.1)', color: 'var(--text-muted)' }
};

export function AlertsTab() {
  const settings = useAppStore((s) => s.settings);
  const updateSettings = useAppStore((s) => s.updateSettings);

  const [snapshot, setSnapshot] = useState<AlertsSnapshot | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Formulário de nova regra
  const [name, setName] = useState('');
  const [metric, setMetric] = useState<AlertMetricKind>('memory_pct');
  const [threshold, setThreshold] = useState('85');
  const [minDurationSec, setMinDurationSec] = useState('30');
  const [cooldownSec, setCooldownSec] = useState('600');
  const [target, setTarget] = useState('C:');
  const [saving, setSaving] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const data = await window.coreshift.alerts.list();
      setSnapshot(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    const unsub = window.coreshift.alerts.onEvent(() => {
      void load();
    });
    const timer = setInterval(() => void load(), 5000);
    return () => {
      unsub();
      clearInterval(timer);
    };
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const numThreshold = Number(threshold);
    const numDuration = Number(minDurationSec);
    const numCooldown = Number(cooldownSec);

    if (!name.trim()) {
      setError('Informe um nome para a regra de alerta.');
      return;
    }
    if (!Number.isFinite(numThreshold) || !Number.isFinite(numDuration) || !Number.isFinite(numCooldown)) {
      setError('Preencha valores numéricos válidos.');
      return;
    }

    setSaving(true);
    try {
      await window.coreshift.alerts.saveRule({
        name: name.trim(),
        metric,
        enabled: true,
        threshold: numThreshold,
        minDurationSec: Math.round(numDuration),
        cooldownSec: Math.round(numCooldown),
        target: metric === 'disk_free_gb' && target.trim() ? target.trim().toUpperCase() : null
      });
      setName('');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const handleToggleRule = async (id: string, enabled: boolean) => {
    await window.coreshift.alerts.toggleRule(id, enabled);
    await load();
  };

  const handleDeleteRule = async (id: string) => {
    await window.coreshift.alerts.deleteRule(id);
    await load();
  };

  const handleClearEvents = async () => {
    await window.coreshift.alerts.clearEvents();
    await load();
  };

  return (
    <div className="space-y-4">
      {/* Controle explícito de alertas em segundo plano */}
      <div
        className="card p-4 flex items-center justify-between gap-4 flex-wrap"
        style={{ borderColor: 'var(--accent-border)', backgroundColor: 'var(--accent-soft)' }}
      >
        <div className="flex items-start gap-3 text-xs">
          <Bell className="w-4 h-4 mt-0.5 shrink-0 text-[var(--accent)]" />
          <div>
            <div className="font-semibold text-[var(--text-primary)]">
              Notificações de alertas em segundo plano (ativação explícita)
            </div>
            <p className="text-[var(--text-secondary)] mt-0.5">
              Quando ativo, regras persistentes disparadas exibem notificação do Windows mesmo com o CoreShift
              minimizado na bandeja. Também controlável pelo ícone da bandeja e em Configurações.
            </p>
          </div>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={settings.backgroundAlertsEnabled}
          onClick={() => void updateSettings({ backgroundAlertsEnabled: !settings.backgroundAlertsEnabled })}
          className="w-11 h-6 rounded-full p-0.5 transition-colors cursor-pointer shrink-0"
          style={{ backgroundColor: settings.backgroundAlertsEnabled ? 'var(--accent)' : 'var(--bg-elevated)' }}
        >
          <span
            className="block w-5 h-5 rounded-full bg-white transition-transform"
            style={{ transform: settings.backgroundAlertsEnabled ? 'translateX(20px)' : 'translateX(0)' }}
          />
        </button>
      </div>

      {error && <div className="card p-3 text-xs text-[var(--danger)] border-[var(--danger)]">{error}</div>}

      {/* Formulário para criar nova regra */}
      <form onSubmit={(e) => void handleCreate(e)} className="card p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold">Nova regra de alerta local</h3>
          <span className="text-[11px] text-[var(--text-muted)]">{METRIC_LABELS[metric].hint}</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5 text-xs">
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Nome da regra"
            className="lg:col-span-2 px-3 py-1.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] outline-none focus:border-[var(--accent)]"
          />

          <select
            value={metric}
            onChange={(e) => setMetric(e.target.value as AlertMetricKind)}
            className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)]"
          >
            {Object.entries(METRIC_LABELS).map(([k, m]) => (
              <option key={k} value={k}>
                {m.label}
              </option>
            ))}
          </select>

          <input
            type="number"
            step="any"
            value={threshold}
            onChange={(e) => setThreshold(e.target.value)}
            placeholder={`Limite (${METRIC_LABELS[metric].unit})`}
            title={`Limite (${METRIC_LABELS[metric].unit})`}
            className="px-3 py-1.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] mono-num"
          />

          <input
            type="number"
            min={5}
            max={3600}
            value={minDurationSec}
            onChange={(e) => setMinDurationSec(e.target.value)}
            placeholder="Duração mín (s)"
            title="Duração mínima contínua em segundos (evita pico isolado)"
            className="px-3 py-1.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] mono-num"
          />

          <input
            type="number"
            min={30}
            max={86400}
            value={cooldownSec}
            onChange={(e) => setCooldownSec(e.target.value)}
            placeholder="Cooldown (s)"
            title="Intervalo mínimo entre notificações (segundos)"
            className="px-3 py-1.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] mono-num"
          />
        </div>

        <div className="flex items-center justify-between gap-2 flex-wrap">
          {metric === 'disk_free_gb' ? (
            <div className="flex items-center gap-2 text-xs">
              <span className="text-[var(--text-secondary)]">Volume (opcional):</span>
              <input
                type="text"
                value={target}
                onChange={(e) => setTarget(e.target.value)}
                placeholder="C:"
                className="w-20 px-2.5 py-1 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] mono-num"
              />
            </div>
          ) : (
            <span className="text-[11px] text-[var(--text-muted)]">
              Sensores indisponíveis nunca disparam alertas falsos.
            </span>
          )}

          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-medium text-[#061210] cursor-pointer disabled:opacity-50"
            style={{ backgroundColor: 'var(--accent)' }}
          >
            <Plus className="w-3.5 h-3.5" />
            {saving ? 'Salvando…' : 'Criar regra'}
          </button>
        </div>
      </form>

      {/* Regras configuradas */}
      <div className="card p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold">Regras configuradas ({snapshot?.statuses.length ?? 0})</h3>
          <button
            type="button"
            onClick={() => void load()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs border border-[var(--border-subtle)] bg-[var(--bg-elevated)] cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Atualizar
          </button>
        </div>

        <div className="space-y-2">
          {(snapshot?.statuses ?? []).map((st) => {
            const badge = STATE_STYLE[st.state];
            const op = st.rule.metric === 'disk_free_gb' ? '<=' : '>=';
            return (
              <div
                key={st.rule.id}
                className="card-elevated p-3 flex items-center justify-between gap-3 flex-wrap text-xs"
              >
                <div className="min-w-0 space-y-1 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-semibold">{st.rule.name}</span>
                    <span
                      className="px-2 py-0.5 rounded-full text-[10px] font-medium"
                      style={{ backgroundColor: badge.bg, color: badge.color }}
                    >
                      {badge.label}
                    </span>
                    <span className="mono-num text-[11px] text-[var(--text-secondary)]">
                      {op} {st.rule.threshold} {st.unit}
                      {st.rule.target ? ` (${st.rule.target})` : ''} • mín {st.rule.minDurationSec}s • cooldown{' '}
                      {st.rule.cooldownSec}s
                    </span>
                  </div>
                  <div className="text-[11px] text-[var(--text-secondary)]">
                    Medição atual:{' '}
                    <strong className="mono-num text-[var(--text-primary)]">
                      {st.currentValue !== null ? `${st.currentValue} ${st.unit}` : 'Não disponível'}
                    </strong>{' '}
                    — {st.statusDetail}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    role="switch"
                    aria-checked={st.rule.enabled}
                    onClick={() => void handleToggleRule(st.rule.id, !st.rule.enabled)}
                    className="w-9 h-5 rounded-full p-0.5 transition-colors cursor-pointer"
                    style={{ backgroundColor: st.rule.enabled ? 'var(--accent)' : 'var(--bg-base)' }}
                    title={st.rule.enabled ? 'Desativar regra' : 'Ativar regra'}
                  >
                    <span
                      className="block w-4 h-4 rounded-full bg-white transition-transform"
                      style={{ transform: st.rule.enabled ? 'translateX(16px)' : 'translateX(0)' }}
                    />
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDeleteRule(st.rule.id)}
                    title="Excluir regra"
                    className="p-1.5 rounded-lg border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--danger)] cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Histórico de disparos e recuperações */}
      <div className="card p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold">Histórico de alertas ({snapshot?.events.length ?? 0})</h3>
          {snapshot && snapshot.events.length > 0 && (
            <button
              type="button"
              onClick={() => void handleClearEvents()}
              className="px-2.5 py-1 rounded-lg text-xs border border-[var(--border-subtle)] bg-[var(--bg-elevated)] cursor-pointer"
            >
              Limpar histórico
            </button>
          )}
        </div>

        {snapshot && snapshot.events.length > 0 ? (
          <div className="space-y-2">
            {snapshot.events.map((ev) => (
              <div key={ev.id} className="card-elevated p-3 text-xs space-y-1">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2">
                    <span
                      className="px-2 py-0.5 rounded-full text-[10px] font-medium"
                      style={{
                        backgroundColor:
                          ev.kind === 'triggered' ? 'rgba(244,63,94,0.16)' : 'rgba(52,211,153,0.14)',
                        color: ev.kind === 'triggered' ? '#f43f5e' : '#34d399'
                      }}
                    >
                      {ev.kind === 'triggered' ? 'Disparado' : 'Recuperado'}
                    </span>
                    <span className="font-semibold">{ev.ruleName}</span>
                  </div>
                  <span className="mono-num text-[11px] text-[var(--text-muted)]">{formatDateTime(ev.ts)}</span>
                </div>
                <div className="text-[11px] text-[var(--text-secondary)]">{ev.evidenceSummary}</div>
              </div>
            ))}
          </div>
        ) : (
          <div className="text-xs text-[var(--text-muted)]">
            Nenhum alerta disparado ainda. Ative uma regra acima para iniciar o monitoramento persistente.
          </div>
        )}
      </div>
    </div>
  );
}
