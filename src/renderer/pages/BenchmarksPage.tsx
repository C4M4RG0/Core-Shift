import { useEffect, useMemo, useState } from 'react';
import {
  Cpu,
  Gauge,
  HardDrive,
  MemoryStick,
  Play,
  Trash2
} from 'lucide-react';
import type { BenchmarkKind, BenchmarkRunRecord } from '@shared/types/v050';
import { MetricCard } from '@renderer/components/MetricCard';
import { formatDateTime, UNAVAILABLE } from '@renderer/lib/format';

function deltaPct(base: number | undefined, next: number | undefined): string {
  if (!base || !next || base <= 0) return '—';
  const pct = ((next - base) / base) * 100;
  const sign = pct > 0 ? '+' : '';
  return `${sign}${pct.toFixed(1)}%`;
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
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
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
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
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
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const latest = runs[0] ?? null;
  const beforeRun = useMemo(() => runs.find((r) => r.id === compareBeforeId) ?? null, [runs, compareBeforeId]);
  const afterRun = useMemo(() => runs.find((r) => r.id === compareAfterId) ?? null, [runs, compareAfterId]);

  return (
    <div className="space-y-5 max-w-[1440px] mx-auto">
      {/* Cabeçalho */}
      <div>
        <h2 className="text-base font-semibold flex items-center gap-2">
          <Gauge className="w-4 h-4 text-[var(--accent)]" />
          Benchmarks Controlados &amp; Comparação Antes/Depois
        </h2>
        <p className="text-xs text-[var(--text-secondary)]">
          Testes locais reproduzíveis de CPU (single/multi-thread), Memória RAM e Armazenamento sequencial com histórico salvo em SQLite.
        </p>
      </div>

      {error && <div className="card p-3 text-xs text-[var(--danger)] border-[var(--danger)]">{error}</div>}

      {/* Controles de execução */}
      <div className="card p-4 space-y-3">
        <div className="flex items-center gap-2 flex-wrap text-xs">
          <input
            type="text"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="Rótulo opcional (ex.: Antes da otimização / Após plano Alto Desempenho)"
            className="flex-1 min-w-[240px] px-3 py-1.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] focus:outline-none focus:border-[var(--accent)]"
          />
          <button
            type="button"
            disabled={runningKind !== null}
            onClick={() => void handleRun('all')}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[var(--accent)] text-white cursor-pointer disabled:opacity-50"
          >
            <Play className="w-3.5 h-3.5" />
            {runningKind === 'all' ? 'Executando suite completa...' : 'Executar Suite Completa'}
          </button>
          <button
            type="button"
            disabled={runningKind !== null}
            onClick={() => void handleRun('cpu')}
            className="px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:border-[var(--accent)] cursor-pointer disabled:opacity-50"
          >
            {runningKind === 'cpu' ? 'CPU...' : 'CPU'}
          </button>
          <button
            type="button"
            disabled={runningKind !== null}
            onClick={() => void handleRun('memory')}
            className="px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:border-[var(--accent)] cursor-pointer disabled:opacity-50"
          >
            {runningKind === 'memory' ? 'RAM...' : 'Memória'}
          </button>
          <button
            type="button"
            disabled={runningKind !== null}
            onClick={() => void handleRun('storage')}
            className="px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:border-[var(--accent)] cursor-pointer disabled:opacity-50"
          >
            {runningKind === 'storage' ? 'Disco...' : 'Armazenamento'}
          </button>
        </div>
      </div>

      {/* Último resultado */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <MetricCard
          label="CPU Single-Thread"
          value={latest?.cpu ? `${latest.cpu.singleThreadOpsPerSec.toLocaleString('pt-BR')} ops/s` : UNAVAILABLE}
          sublabel={latest?.cpu ? `SHA-256 contínuo (${latest.cpu.singleThreadMs} ms)` : 'Execute o teste de CPU'}
          icon={<Cpu className="w-4 h-4" />}
        />
        <MetricCard
          label="CPU Multi-Thread"
          value={latest?.cpu ? `${latest.cpu.multiThreadOpsPerSec.toLocaleString('pt-BR')} ops/s` : UNAVAILABLE}
          sublabel={latest?.cpu ? `${latest.cpu.threadsUsed} threads paralelas` : 'Worker threads reais'}
          icon={<Cpu className="w-4 h-4" />}
        />
        <MetricCard
          label="Memória RAM (Cópia)"
          value={latest?.memory ? `${latest.memory.copyMBps.toLocaleString('pt-BR')} MB/s` : UNAVAILABLE}
          sublabel={
            latest?.memory
              ? `Escrita ${latest.memory.writeMBps} • Leitura ${latest.memory.readMBps} MB/s`
              : 'Buffer 64 MB'
          }
          icon={<MemoryStick className="w-4 h-4" />}
        />
        <MetricCard
          label="Disco (Leitura / Escrita)"
          value={latest?.storage ? `${latest.storage.seqReadMBps.toLocaleString('pt-BR')} MB/s` : UNAVAILABLE}
          sublabel={
            latest?.storage
              ? `Escrita seq.: ${latest.storage.seqWriteMBps} MB/s (${latest.storage.fileSizeMB} MB)`
              : 'Arquivo temporário isolado'
          }
          icon={<HardDrive className="w-4 h-4" />}
        />
      </div>

      {/* Comparação Antes vs Depois */}
      {runs.length >= 2 && (
        <div className="card p-4 space-y-3">
          <h3 className="text-sm font-semibold">Comparação Antes / Depois</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            <label className="space-y-1">
              <span className="text-[var(--text-secondary)]">Base (Antes)</span>
              <select
                value={compareBeforeId}
                onChange={(e) => setCompareBeforeId(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)]"
              >
                <option value="">Selecione...</option>
                {runs.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.label} — {formatDateTime(r.createdAt)}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-[var(--text-secondary)]">Comparado (Depois)</span>
              <select
                value={compareAfterId}
                onChange={(e) => setCompareAfterId(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)]"
              >
                <option value="">Selecione...</option>
                {runs.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.label} — {formatDateTime(r.createdAt)}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {beforeRun && afterRun && (
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs mono-num">
              <div className="p-2.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
                <div className="text-[11px] text-[var(--text-muted)]">CPU Single-Thread</div>
                <div className="text-sm font-semibold mt-0.5">
                  {deltaPct(beforeRun.cpu?.singleThreadOpsPerSec, afterRun.cpu?.singleThreadOpsPerSec)}
                </div>
              </div>
              <div className="p-2.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
                <div className="text-[11px] text-[var(--text-muted)]">CPU Multi-Thread</div>
                <div className="text-sm font-semibold mt-0.5">
                  {deltaPct(beforeRun.cpu?.multiThreadOpsPerSec, afterRun.cpu?.multiThreadOpsPerSec)}
                </div>
              </div>
              <div className="p-2.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
                <div className="text-[11px] text-[var(--text-muted)]">RAM Cópia</div>
                <div className="text-sm font-semibold mt-0.5">
                  {deltaPct(beforeRun.memory?.copyMBps, afterRun.memory?.copyMBps)}
                </div>
              </div>
              <div className="p-2.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
                <div className="text-[11px] text-[var(--text-muted)]">Disco Escrita Seq.</div>
                <div className="text-sm font-semibold mt-0.5">
                  {deltaPct(beforeRun.storage?.seqWriteMBps, afterRun.storage?.seqWriteMBps)}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Histórico */}
      <div className="card p-4 space-y-3">
        <h3 className="text-sm font-semibold">Histórico de Execuções ({runs.length})</h3>
        {runs.length > 0 ? (
          <div className="divide-y divide-[var(--border-subtle)] text-xs">
            {runs.map((r) => (
              <div key={r.id} className="py-2.5 flex items-center justify-between gap-3 flex-wrap">
                <div className="min-w-0 flex-1">
                  <div className="font-semibold">{r.label}</div>
                  <div className="text-[11px] text-[var(--text-muted)] mono-num">
                    {formatDateTime(r.createdAt)} • {r.totalDurationMs} ms
                    {r.cpu ? ` • CPU ST ${r.cpu.singleThreadOpsPerSec.toLocaleString('pt-BR')} / MT ${r.cpu.multiThreadOpsPerSec.toLocaleString('pt-BR')} ops/s` : ''}
                    {r.memory ? ` • RAM ${r.memory.copyMBps} MB/s` : ''}
                    {r.storage ? ` • Disco W:${r.storage.seqWriteMBps} / R:${r.storage.seqReadMBps} MB/s` : ''}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleDelete(r.id)}
                  className="p-1.5 rounded-md text-[var(--text-muted)] hover:text-[var(--danger)] cursor-pointer"
                  title="Remover registro"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        ) : (
          <div className="py-6 text-center text-xs text-[var(--text-muted)]">
            Nenhum benchmark registrado ainda. Execute um teste acima para iniciar seu histórico.
          </div>
        )}
      </div>
    </div>
  );
}
