import { useEffect, useMemo, useState } from 'react';
import { Gauge, Play, Trash2 } from 'lucide-react';
import type { BenchmarkKind, BenchmarkRunRecord } from '@shared/types/v050';
import {
  Button,
  EmptyState,
  List,
  ListRow,
  Panel,
  Select,
  TextField,
  Toast
} from '@renderer/components/ui';
import { formatDateTime, formatPercent, UNAVAILABLE } from '@renderer/lib/format';

function deltaPct(base: number | undefined, next: number | undefined): string {
  if (!base || !next || base <= 0) return '—';
  const pct = ((next - base) / base) * 100;
  const sign = pct > 0 ? '+' : '';
  return `${sign}${formatPercent(pct, 1)}`;
}

export function BenchmarksPage() {
  const [runs, setRuns] = useState<BenchmarkRunRecord[]>([]);
  const [runningKind, setRunningKind] = useState<BenchmarkKind | null>(null);
  const [label, setLabel] = useState('');
  const [error, setError] = useState<string | null>(null);

  const [compareBeforeId, setCompareBeforeId] = useState('');
  const [compareAfterId, setCompareAfterId] = useState('');

  const loadRuns = async () => {
    try {
      const list = await window.coreshift.benchmarks.list();
      setRuns(list);
      if (list.length >= 2 && !compareBeforeId && !compareAfterId) {
        setCompareAfterId(list[0]!.id);
        setCompareBeforeId(list[1]!.id);
      }
    } catch {
      setError('Não foi possível carregar o histórico de benchmarks.');
    }
  };

  useEffect(() => {
    void loadRuns();
  }, []);

  const handleRun = async (kind: BenchmarkKind) => {
    setRunningKind(kind);
    setError(null);
    try {
      const created = await window.coreshift.benchmarks.run(kind, label.trim() || undefined);
      setLabel('');
      const updated = await window.coreshift.benchmarks.list();
      setRuns(updated);
      if (updated.length >= 2) {
        setCompareAfterId(created.id);
        setCompareBeforeId(updated[1]!.id);
      }
    } catch {
      setError('Não foi possível executar o benchmark selecionado. Tente novamente.');
    } finally {
      setRunningKind(null);
    }
  };

  const handleDelete = async (id: string) => {
    setError(null);
    try {
      await window.coreshift.benchmarks.remove(id);
      if (compareBeforeId === id) setCompareBeforeId('');
      if (compareAfterId === id) setCompareAfterId('');
      await loadRuns();
    } catch {
      setError('Não foi possível remover o registro do histórico.');
    }
  };

  const latest = runs[0] ?? null;
  const beforeRun = useMemo(() => runs.find((r) => r.id === compareBeforeId) ?? null, [runs, compareBeforeId]);
  const afterRun = useMemo(() => runs.find((r) => r.id === compareAfterId) ?? null, [runs, compareAfterId]);

  const runOptions = useMemo(
    () => [
      { value: '', label: 'Selecione…' },
      ...runs.map((r) => ({ value: r.id, label: `${r.label} — ${formatDateTime(r.createdAt)}` }))
    ],
    [runs]
  );

  return (
    <div className="flex flex-col gap-[var(--space-panel-gap)]">
      <div>
        <h2 className="text-[17px] font-semibold text-[var(--text-primary)]">
          Benchmarks controlados e comparação antes/depois
        </h2>
        <p className="text-[12.5px] text-[var(--text-secondary)]">
          Testes locais reproduzíveis de CPU (single/multi-thread), Memória RAM e Armazenamento sequencial com histórico salvo em SQLite.
        </p>
      </div>

      {error && <Toast tone="danger" message={error} onDismiss={() => setError(null)} />}

      <Panel>
        <div className="flex items-end gap-2 flex-wrap">
          <div className="flex-1 min-w-[240px]">
            <TextField
              label="Rótulo opcional"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="Ex.: Antes da otimização / Após plano Alto Desempenho"
            />
          </div>
          <Button
            size="sm"
            variant="primary"
            loading={runningKind === 'all'}
            disabled={runningKind !== null && runningKind !== 'all'}
            icon={<Play className="w-3.5 h-3.5" />}
            onClick={() => void handleRun('all')}
          >
            {runningKind === 'all' ? 'Executando suíte completa…' : 'Executar suíte completa'}
          </Button>
          <Button
            size="sm"
            variant="secondary"
            loading={runningKind === 'cpu'}
            disabled={runningKind !== null && runningKind !== 'cpu'}
            onClick={() => void handleRun('cpu')}
          >
            {runningKind === 'cpu' ? 'Testando CPU…' : 'Testar CPU'}
          </Button>
          <Button
            size="sm"
            variant="secondary"
            loading={runningKind === 'memory'}
            disabled={runningKind !== null && runningKind !== 'memory'}
            onClick={() => void handleRun('memory')}
          >
            {runningKind === 'memory' ? 'Testando RAM…' : 'Testar Memória'}
          </Button>
          <Button
            size="sm"
            variant="secondary"
            loading={runningKind === 'storage'}
            disabled={runningKind !== null && runningKind !== 'storage'}
            onClick={() => void handleRun('storage')}
          >
            {runningKind === 'storage' ? 'Testando Disco…' : 'Testar Armazenamento'}
          </Button>
        </div>
      </Panel>

      <Panel padded={false} className="overflow-hidden">
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[var(--border-subtle)]">
          <BenchCell
            label="CPU Single-Thread"
            value={latest?.cpu ? `${latest.cpu.singleThreadOpsPerSec.toLocaleString('pt-BR')} ops/s` : UNAVAILABLE}
            detail={latest?.cpu ? `SHA-256 contínuo (${latest.cpu.singleThreadMs} ms)` : 'Execute o teste de CPU'}
          />
          <BenchCell
            label="CPU Multi-Thread"
            value={latest?.cpu ? `${latest.cpu.multiThreadOpsPerSec.toLocaleString('pt-BR')} ops/s` : UNAVAILABLE}
            detail={latest?.cpu ? `${latest.cpu.threadsUsed} threads paralelas` : 'Worker threads reais'}
          />
          <BenchCell
            label="Memória RAM (Cópia)"
            value={latest?.memory ? `${latest.memory.copyMBps.toLocaleString('pt-BR')} MB/s` : UNAVAILABLE}
            detail={
              latest?.memory
                ? `Escrita ${latest.memory.writeMBps} • Leitura ${latest.memory.readMBps} MB/s`
                : 'Buffer 64 MB'
            }
          />
          <BenchCell
            label="Disco (Leitura / Escrita)"
            value={latest?.storage ? `${latest.storage.seqReadMBps.toLocaleString('pt-BR')} MB/s` : UNAVAILABLE}
            detail={
              latest?.storage
                ? `Escrita seq.: ${latest.storage.seqWriteMBps} MB/s (${latest.storage.fileSizeMB} MB)`
                : 'Arquivo temporário isolado'
            }
          />
        </div>
      </Panel>

      {runs.length >= 2 && (
        <Panel title="Comparação antes e depois" className="space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <Select
              label="Base (Antes)"
              value={compareBeforeId}
              onChange={(e) => setCompareBeforeId(e.target.value)}
              options={runOptions}
            />
            <Select
              label="Comparado (Depois)"
              value={compareAfterId}
              onChange={(e) => setCompareAfterId(e.target.value)}
              options={runOptions}
            />
          </div>

          {beforeRun && afterRun && (
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 text-[12.5px] mono-num">
              <div className="p-2.5 rounded-[var(--radius-control)] bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
                <div className="text-[11px] text-[var(--text-muted)]">CPU Single-Thread</div>
                <div className="text-[14px] font-semibold mt-0.5">
                  {deltaPct(beforeRun.cpu?.singleThreadOpsPerSec, afterRun.cpu?.singleThreadOpsPerSec)}
                </div>
              </div>
              <div className="p-2.5 rounded-[var(--radius-control)] bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
                <div className="text-[11px] text-[var(--text-muted)]">CPU Multi-Thread</div>
                <div className="text-[14px] font-semibold mt-0.5">
                  {deltaPct(beforeRun.cpu?.multiThreadOpsPerSec, afterRun.cpu?.multiThreadOpsPerSec)}
                </div>
              </div>
              <div className="p-2.5 rounded-[var(--radius-control)] bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
                <div className="text-[11px] text-[var(--text-muted)]">RAM Cópia</div>
                <div className="text-[14px] font-semibold mt-0.5">
                  {deltaPct(beforeRun.memory?.copyMBps, afterRun.memory?.copyMBps)}
                </div>
              </div>
              <div className="p-2.5 rounded-[var(--radius-control)] bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
                <div className="text-[11px] text-[var(--text-muted)]">Disco Escrita Seq.</div>
                <div className="text-[14px] font-semibold mt-0.5">
                  {deltaPct(beforeRun.storage?.seqWriteMBps, afterRun.storage?.seqWriteMBps)}
                </div>
              </div>
            </div>
          )}
        </Panel>
      )}

      <Panel title={`Histórico de execuções (${runs.length})`} padded={false}>
        {runs.length > 0 ? (
          <List ariaLabel="Histórico de benchmarks" className="border-0">
            {runs.map((r) => (
              <ListRow key={r.id} className="flex-wrap gap-3 py-2.5 px-4 text-[12.5px]">
                <div className="min-w-0 flex-1">
                  <div className="font-semibold text-[var(--text-primary)]">{r.label}</div>
                  <div className="text-[11px] text-[var(--text-muted)] mono-num">
                    {formatDateTime(r.createdAt)} • {r.totalDurationMs} ms
                    {r.cpu
                      ? ` • CPU ST ${r.cpu.singleThreadOpsPerSec.toLocaleString('pt-BR')} / MT ${r.cpu.multiThreadOpsPerSec.toLocaleString('pt-BR')} ops/s`
                      : ''}
                    {r.memory ? ` • RAM ${r.memory.copyMBps} MB/s` : ''}
                    {r.storage ? ` • Disco W:${r.storage.seqWriteMBps} / R:${r.storage.seqReadMBps} MB/s` : ''}
                  </div>
                </div>
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={`Remover benchmark ${r.label}`}
                  icon={<Trash2 className="w-3.5 h-3.5" />}
                  onClick={() => void handleDelete(r.id)}
                  className="text-[var(--danger)]"
                >
                  Remover
                </Button>
              </ListRow>
            ))}
          </List>
        ) : (
          <div className="p-4">
            <EmptyState
              icon={<Gauge className="w-5 h-5" />}
              title="Nenhum benchmark registrado ainda"
              description="Execute a suíte completa ou um teste individual para iniciar o histórico comparativo."
              actionLabel="Executar suíte completa"
              onAction={() => void handleRun('all')}
            />
          </div>
        )}
      </Panel>
    </div>
  );
}

function BenchCell({ label, value, detail }: { label: string; value: string; detail: string }) {
  const isUnavailable = value === UNAVAILABLE;
  const displayValue = isUnavailable ? '—' : value;
  const displayDetail = isUnavailable ? UNAVAILABLE : detail;
  return (
    <div className="px-4 py-3.5 flex flex-col gap-1 min-w-0">
      <div className="text-[11.5px] font-medium text-[var(--text-secondary)] truncate">{label}</div>
      <div className="cs-display text-[22px] leading-tight font-semibold text-[var(--text-primary)] truncate">
        {displayValue}
      </div>
      <div
        className={`text-[11px] tabular-nums truncate ${
          isUnavailable ? 'text-[var(--text-muted)]' : 'text-[var(--text-secondary)]'
        }`}
        title={displayDetail}
      >
        {displayDetail}
      </div>
    </div>
  );
}
