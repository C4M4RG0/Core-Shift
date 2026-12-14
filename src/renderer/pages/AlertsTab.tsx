import { useEffect, useState } from 'react';
import { Bell, Plus, RefreshCw, Trash2 } from 'lucide-react';
import type {
  AlertMetricKind,
  AlertRuntimeState,
  AlertsSnapshot
} from '@shared/types/alerts';
import { formatDateTime } from '@renderer/lib/format';
import { useAppStore } from '@renderer/stores/useAppStore';
import {
  Button,
  EmptyState,
  List,
  ListRow,
  Panel,
  Select,
  Switch,
  TextField,
  Toast
} from '@renderer/components/ui';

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

const STATE_BADGE: Record<AlertRuntimeState, { label: string; className: string }> = {
  ok: { label: 'Normal', className: 'bg-[var(--risk-safe-bg)] text-[var(--risk-safe)]' },
  pending: { label: 'Aguardando duração', className: 'bg-[var(--risk-moderate-bg)] text-[var(--risk-moderate)]' },
  firing: { label: 'Disparado', className: 'bg-[var(--risk-experimental-bg)] text-[var(--risk-experimental)]' },
  'sensor-unavailable': { label: 'Sensor indisponível', className: 'bg-[var(--neutral-bg)] text-[var(--text-secondary)]' },
  disabled: { label: 'Desativada', className: 'bg-[var(--neutral-bg)] text-[var(--text-muted)]' }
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
    } catch {
      setError('Não foi possível carregar as regras e eventos de alerta.');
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
    } catch {
      setError('Não foi possível salvar a regra de alerta.');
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
      <Panel>
        <div className="flex items-center justify-between gap-4 flex-wrap">
          <div className="flex items-start gap-3 text-xs flex-1 min-w-0">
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
          <Switch
            label="Alertas em segundo plano"
            checked={settings.backgroundAlertsEnabled}
            onChange={(checked) => void updateSettings({ backgroundAlertsEnabled: checked })}
          />
        </div>
      </Panel>

      {error && <Toast tone="danger" message={error} onDismiss={() => setError(null)} />}

      {/* Formulário para criar nova regra */}
      <Panel title="Nova regra de alerta local" description={METRIC_LABELS[metric].hint}>
        <form onSubmit={(e) => void handleCreate(e)} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
            <div className="lg:col-span-2">
              <TextField
                label="Nome da regra"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ex.: RAM alta contínua"
              />
            </div>

            <Select
              label="Métrica"
              value={metric}
              onChange={(e) => setMetric(e.target.value as AlertMetricKind)}
              options={Object.entries(METRIC_LABELS).map(([k, m]) => ({
                value: k,
                label: m.label
              }))}
            />

            <TextField
              label={`Limite (${METRIC_LABELS[metric].unit})`}
              type="number"
              step="any"
              value={threshold}
              onChange={(e) => setThreshold(e.target.value)}
              placeholder={METRIC_LABELS[metric].unit}
            />

            <TextField
              label="Duração mín (s)"
              type="number"
              min={5}
              max={3600}
              value={minDurationSec}
              onChange={(e) => setMinDurationSec(e.target.value)}
              placeholder="30"
            />

            <TextField
              label="Cooldown (s)"
              type="number"
              min={30}
              max={86400}
              value={cooldownSec}
              onChange={(e) => setCooldownSec(e.target.value)}
              placeholder="600"
            />
          </div>

          <div className="flex items-end justify-between gap-3 flex-wrap">
            {metric === 'disk_free_gb' ? (
              <div className="w-36">
                <TextField
                  label="Volume (opcional)"
                  value={target}
                  onChange={(e) => setTarget(e.target.value)}
                  placeholder="C:"
                />
              </div>
            ) : (
              <span className="text-[11px] text-[var(--text-muted)]">
                Sensores indisponíveis nunca disparam alertas falsos.
              </span>
            )}

            <Button
              type="submit"
              variant="primary"
              size="sm"
              loading={saving}
              icon={<Plus className="w-3.5 h-3.5" />}
            >
              {saving ? 'Salvando…' : 'Criar regra'}
            </Button>
          </div>
        </form>
      </Panel>

      {/* Regras configuradas */}
      <Panel
        title={`Regras configuradas (${snapshot?.statuses.length ?? 0})`}
        padded={false}
        actions={
          <Button
            variant="secondary"
            size="sm"
            loading={loading}
            icon={<RefreshCw className="w-3.5 h-3.5" />}
            onClick={() => void load()}
          >
            Atualizar
          </Button>
        }
      >
        {(snapshot?.statuses ?? []).length > 0 ? (
          <List>
            {(snapshot?.statuses ?? []).map((st) => {
              const badge = STATE_BADGE[st.state];
              const op = st.rule.metric === 'disk_free_gb' ? '<=' : '>=';
              return (
                <ListRow key={st.rule.id}>
                  <div className="min-w-0 space-y-1 flex-1 text-xs">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-semibold text-[var(--text-primary)]">{st.rule.name}</span>
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-[var(--radius-control)] text-[11px] font-medium ${badge.className}`}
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
                    <Switch
                      label={st.rule.enabled ? 'Ativa' : 'Pausada'}
                      checked={st.rule.enabled}
                      onChange={(checked) => void handleToggleRule(st.rule.id, checked)}
                    />
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={`Excluir regra ${st.rule.name}`}
                      icon={<Trash2 className="w-3.5 h-3.5 text-[var(--danger)]" />}
                      onClick={() => void handleDeleteRule(st.rule.id)}
                    />
                  </div>
                </ListRow>
              );
            })}
          </List>
        ) : (
          <div className="p-4">
            <EmptyState
              title="Nenhuma regra configurada"
              description="Crie uma regra no formulário acima para monitorar CPU, memória, disco ou temperatura."
            />
          </div>
        )}
      </Panel>

      {/* Histórico de disparos e recuperações */}
      <Panel
        title={`Histórico de alertas (${snapshot?.events.length ?? 0})`}
        padded={false}
        actions={
          snapshot && snapshot.events.length > 0 ? (
            <Button variant="secondary" size="sm" onClick={() => void handleClearEvents()}>
              Limpar histórico
            </Button>
          ) : undefined
        }
      >
        {snapshot && snapshot.events.length > 0 ? (
          <List>
            {snapshot.events.map((ev) => (
              <ListRow key={ev.id}>
                <div className="flex-1 min-w-0 text-xs space-y-1">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-[var(--radius-control)] text-[11px] font-medium ${
                          ev.kind === 'triggered'
                            ? 'bg-[var(--risk-experimental-bg)] text-[var(--risk-experimental)]'
                            : 'bg-[var(--risk-safe-bg)] text-[var(--risk-safe)]'
                        }`}
                      >
                        {ev.kind === 'triggered' ? 'Disparado' : 'Recuperado'}
                      </span>
                      <span className="font-semibold text-[var(--text-primary)]">{ev.ruleName}</span>
                    </div>
                    <span className="mono-num text-[11px] text-[var(--text-muted)]">{formatDateTime(ev.ts)}</span>
                  </div>
                  <div className="text-[11px] text-[var(--text-secondary)]">{ev.evidenceSummary}</div>
                </div>
              </ListRow>
            ))}
          </List>
        ) : (
          <div className="p-4">
            <EmptyState
              title="Nenhum alerta disparado ainda"
              description="Ative uma regra acima para iniciar o monitoramento persistente."
            />
          </div>
        )}
      </Panel>
    </div>
  );
}
