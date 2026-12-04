import { useEffect, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Download,
  Globe,
  Network,
  Play,
  RefreshCw,
  Trash2
} from 'lucide-react';
import type { NetworkInfoReport, PingTestResult } from '@shared/types/v050';
import { MetricCard } from '@renderer/components/MetricCard';
import { UNAVAILABLE } from '@renderer/lib/format';

const QUICK_TARGETS = [
  { label: 'Cloudflare (1.1.1.1)', value: '1.1.1.1' },
  { label: 'Google DNS (8.8.8.8)', value: '8.8.8.8' },
  { label: 'Quad9 (9.9.9.9)', value: '9.9.9.9' }
];

export function NetworkPage() {
  const [report, setReport] = useState<NetworkInfoReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [target, setTarget] = useState('1.1.1.1');
  const [count, setCount] = useState(4);
  const [pinging, setPinging] = useState(false);
  const [pingResult, setPingResult] = useState<PingTestResult | null>(null);

  const [flushing, setFlushing] = useState(false);
  const [redactExport, setRedactExport] = useState(true);

  const loadInfo = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await window.coreshift.network.info();
      setReport(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadInfo();
  }, []);

  const handlePing = async () => {
    setPinging(true);
    setError(null);
    setNotice(null);
    try {
      const res = await window.coreshift.network.ping(target, count);
      setPingResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setPinging(false);
    }
  };

  const handleFlushDns = async () => {
    setFlushing(true);
    setError(null);
    setNotice(null);
    try {
      const res = await window.coreshift.network.flushDns();
      if (res.ok) {
        setNotice(res.message);
      } else {
        setError(res.message);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setFlushing(false);
    }
  };

  const handleExport = async () => {
    setError(null);
    setNotice(null);
    try {
      const res = await window.coreshift.network.exportConfig(redactExport);
      if (res.saved && res.path) {
        setNotice(`Configurações de rede exportadas para ${res.path}`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const activeAdapters = (report?.adapters ?? []).filter((a) => a.status.toLowerCase() === 'up');

  return (
    <div className="space-y-5 max-w-[1440px] mx-auto">
      {/* Cabeçalho */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h2 className="text-base font-semibold flex items-center gap-2">
            <Network className="w-4 h-4 text-[var(--accent)]" />
            Rede e Internet
          </h2>
          <p className="text-xs text-[var(--text-secondary)]">
            Adaptadores reais, IPv4/IPv6, DNS, teste de latência/jitter/perda de pacotes e limpeza segura de cache DNS.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap text-xs">
          <button
            type="button"
            onClick={() => void handleFlushDns()}
            disabled={flushing}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--accent)] cursor-pointer disabled:opacity-50"
          >
            <Trash2 className="w-3.5 h-3.5" />
            {flushing ? 'Limpando DNS...' : 'Limpar cache DNS'}
          </button>
          <button
            type="button"
            onClick={() => void handleExport()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--accent)] cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Exportar JSON
          </button>
          <button
            type="button"
            onClick={() => void loadInfo()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Atualizar
          </button>
        </div>
      </div>

      {error && <div className="card p-3 text-xs text-[var(--danger)] border-[var(--danger)]">{error}</div>}
      {notice && (
        <div className="card p-3 text-xs text-[var(--success)] border-[var(--success)] flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* Resumo */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <MetricCard
          label="Adaptadores ativos"
          value={report ? `${activeAdapters.length} / ${report.adapters.length}` : '—'}
          sublabel={report ? `Host: ${report.hostname}` : 'Consultando adaptadores'}
          icon={<Network className="w-4 h-4" />}
        />
        <MetricCard
          label="Latência média"
          value={pingResult?.avgMs !== null && pingResult?.avgMs !== undefined ? `${pingResult.avgMs} ms` : UNAVAILABLE}
          sublabel={pingResult ? `Destino: ${pingResult.target}` : 'Execute um teste abaixo'}
          icon={<Activity className="w-4 h-4" />}
        />
        <MetricCard
          label="Jitter estimado"
          value={
            pingResult?.jitterMs !== null && pingResult?.jitterMs !== undefined
              ? `${pingResult.jitterMs} ms`
              : UNAVAILABLE
          }
          sublabel={
            pingResult && pingResult.minMs !== null && pingResult.maxMs !== null
              ? `Mín ${pingResult.minMs} ms • Máx ${pingResult.maxMs} ms`
              : 'Variação entre pacotes'
          }
          icon={<Globe className="w-4 h-4" />}
        />
        <MetricCard
          label="Perda de pacotes"
          value={pingResult ? `${pingResult.lossPct}%` : UNAVAILABLE}
          sublabel={pingResult ? `${pingResult.received}/${pingResult.sent} recebidos` : 'ICMP via ping.exe'}
        />
      </div>

      {/* Teste de latência / jitter / perda */}
      <div className="card p-4 space-y-3">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div>
            <h3 className="text-sm font-semibold">Teste de Latência, Jitter e Perda de Pacotes</h3>
            <p className="text-xs text-[var(--text-secondary)]">
              Executa ICMP real via `ping.exe` do Windows sem alterar nenhuma configuração do adaptador.
            </p>
          </div>
          <label className="inline-flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer">
            <input
              type="checkbox"
              checked={redactExport}
              onChange={(e) => setRedactExport(e.target.checked)}
              className="accent-[var(--accent)]"
            />
            Ocultar IP/MAC/hostname ao exportar JSON
          </label>
        </div>

        <div className="flex items-center gap-2 flex-wrap text-xs">
          {QUICK_TARGETS.map((qt) => (
            <button
              key={qt.value}
              type="button"
              onClick={() => setTarget(qt.value)}
              className="px-2.5 py-1 rounded-md border cursor-pointer"
              style={{
                borderColor: target === qt.value ? 'var(--accent)' : 'var(--border-subtle)',
                backgroundColor: target === qt.value ? 'var(--accent-soft)' : 'transparent',
                color: target === qt.value ? 'var(--accent)' : 'var(--text-secondary)'
              }}
            >
              {qt.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 flex-wrap text-xs">
          <input
            type="text"
            value={target}
            onChange={(e) => setTarget(e.target.value)}
            placeholder="Ex.: 1.1.1.1 ou cloudflare.com"
            className="flex-1 min-w-[200px] px-3 py-1.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] mono-num focus:outline-none focus:border-[var(--accent)]"
          />
          <select
            value={count}
            onChange={(e) => setCount(Number(e.target.value))}
            className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)]"
          >
            <option value={4}>4 pacotes</option>
            <option value={6}>6 pacotes</option>
            <option value={8}>8 pacotes</option>
          </select>
          <button
            type="button"
            onClick={() => void handlePing()}
            disabled={pinging || !target.trim()}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[var(--accent)] text-white cursor-pointer disabled:opacity-50"
          >
            <Play className="w-3.5 h-3.5" />
            {pinging ? 'Testando...' : 'Executar teste'}
          </button>
        </div>

        {pingResult && (
          <pre className="p-3 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[11px] text-[var(--text-secondary)] overflow-x-auto max-h-48 mono-num">
            {pingResult.rawOutput}
          </pre>
        )}
      </div>

      {/* Lista de adaptadores */}
      <div className="card p-4 space-y-3">
        <h3 className="text-sm font-semibold">Adaptadores de Rede</h3>
        {report && report.adapters.length > 0 ? (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            {report.adapters.map((a) => (
              <div
                key={`${a.name}-${a.macAddress ?? ''}`}
                className="p-3 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] space-y-1.5 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="font-semibold truncate">{a.name}</div>
                  <span
                    className="text-[11px] px-2 py-0.5 rounded shrink-0"
                    style={{
                      backgroundColor:
                        a.status.toLowerCase() === 'up' ? 'var(--accent-soft)' : 'var(--bg-surface)',
                      color:
                        a.status.toLowerCase() === 'up' ? 'var(--success)' : 'var(--text-muted)'
                    }}
                  >
                    {a.status} {a.linkSpeed ? `• ${a.linkSpeed}` : ''}
                  </span>
                </div>
                <div className="text-[11px] text-[var(--text-muted)] truncate">{a.description}</div>
                <div className="grid grid-cols-2 gap-x-3 gap-y-1 pt-1 text-[11px] mono-num">
                  <div>
                    <span className="text-[var(--text-muted)]">IPv4: </span>
                    {a.ipv4.length > 0 ? a.ipv4.join(', ') : UNAVAILABLE}
                  </div>
                  <div>
                    <span className="text-[var(--text-muted)]">MAC: </span>
                    {a.macAddress ?? UNAVAILABLE}
                  </div>
                  <div>
                    <span className="text-[var(--text-muted)]">Gateway: </span>
                    {a.gateways.length > 0 ? a.gateways.join(', ') : UNAVAILABLE}
                  </div>
                  <div>
                    <span className="text-[var(--text-muted)]">DHCP: </span>
                    {a.dhcpEnabled === null ? UNAVAILABLE : a.dhcpEnabled ? 'Ativo' : 'Estático'}
                  </div>
                  <div className="col-span-2">
                    <span className="text-[var(--text-muted)]">DNS: </span>
                    {a.dnsServers.length > 0 ? a.dnsServers.join(', ') : UNAVAILABLE}
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="py-6 text-center text-xs text-[var(--text-muted)]">
            {loading ? 'Consultando adaptadores de rede...' : 'Nenhum adaptador encontrado.'}
          </div>
        )}
      </div>
    </div>
  );
}
