import { useEffect, useState } from 'react';
import { Download, Network, Play, RefreshCw, Trash2 } from 'lucide-react';
import type { NetworkInfoReport, PingTestResult } from '@shared/types/v050';
import {
  Button,
  Checkbox,
  EmptyState,
  List,
  ListRow,
  Panel,
  Select,
  TextField,
  Toast
} from '@renderer/components/ui';
import { UNAVAILABLE } from '@renderer/lib/format';

const QUICK_TARGETS = [
  { label: 'Cloudflare (1.1.1.1)', value: '1.1.1.1' },
  { label: 'Google DNS (8.8.8.8)', value: '8.8.8.8' },
  { label: 'Quad9 (9.9.9.9)', value: '9.9.9.9' }
];

const PACKET_OPTIONS = [
  { value: '4', label: '4 pacotes' },
  { value: '6', label: '6 pacotes' },
  { value: '8', label: '8 pacotes' }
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
    } catch {
      setError('Não foi possível consultar os adaptadores de rede. Tente atualizar novamente.');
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
    } catch {
      setError('Não foi possível executar o teste de latência. Verifique o endereço informado.');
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
    } catch {
      setError('Não foi possível limpar o cache DNS. Tente novamente.');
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
    } catch {
      setError('Não foi possível exportar as configurações de rede.');
    }
  };

  const activeAdapters = (report?.adapters ?? []).filter((a) => a.status.toLowerCase() === 'up');

  return (
    <div className="flex flex-col gap-[var(--space-panel-gap)]">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h2 className="text-[17px] font-semibold text-[var(--text-primary)]">Rede e internet</h2>
          <p className="text-[12.5px] text-[var(--text-secondary)]">
            Adaptadores reais, IPv4/IPv6, DNS, teste de latência/jitter/perda de pacotes e limpeza segura de cache DNS.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <Button
            size="sm"
            variant="secondary"
            loading={flushing}
            icon={<Trash2 className="w-3.5 h-3.5" />}
            onClick={() => void handleFlushDns()}
          >
            {flushing ? 'Limpando DNS…' : 'Limpar cache DNS'}
          </Button>
          <Button
            size="sm"
            variant="secondary"
            icon={<Download className="w-3.5 h-3.5" />}
            onClick={() => void handleExport()}
          >
            Exportar JSON
          </Button>
          <Button
            size="sm"
            variant="secondary"
            loading={loading}
            icon={<RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />}
            onClick={() => void loadInfo()}
          >
            Atualizar rede
          </Button>
        </div>
      </div>

      {error && <Toast tone="danger" message={error} onDismiss={() => setError(null)} />}
      {notice && <Toast tone="safe" message={notice} onDismiss={() => setNotice(null)} />}
      {report?.isPartial && (
        <Toast
          tone="moderate"
          message="Leitura parcial de rede"
          detail={
            report.partialReason ??
            'Algumas informações de adaptadores, DNS ou gateway não responderam a tempo. Clique em "Atualizar rede" para tentar novamente.'
          }
        />
      )}

      <Panel padded={false} className="overflow-hidden">
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[var(--border-subtle)]">
          <NetStatCell
            label="Adaptadores ativos"
            value={report ? `${activeAdapters.length} / ${report.adapters.length}` : '—'}
            detail={report ? `Host: ${report.hostname}` : 'Consultando adaptadores'}
          />
          <NetStatCell
            label="Latência média"
            value={pingResult?.avgMs !== null && pingResult?.avgMs !== undefined ? `${pingResult.avgMs} ms` : UNAVAILABLE}
            detail={pingResult ? `Destino: ${pingResult.target}` : 'Execute um teste abaixo'}
          />
          <NetStatCell
            label="Jitter estimado"
            value={
              pingResult?.jitterMs !== null && pingResult?.jitterMs !== undefined
                ? `${pingResult.jitterMs} ms`
                : UNAVAILABLE
            }
            detail={
              pingResult && pingResult.minMs !== null && pingResult.maxMs !== null
                ? `Mín ${pingResult.minMs} ms • Máx ${pingResult.maxMs} ms`
                : 'Variação entre pacotes'
            }
          />
          <NetStatCell
            label="Perda de pacotes"
            value={pingResult ? `${pingResult.lossPct}%` : UNAVAILABLE}
            detail={pingResult ? `${pingResult.received}/${pingResult.sent} recebidos` : 'ICMP via ping.exe'}
          />
        </div>
      </Panel>

      <Panel
        title="Teste de latência, jitter e perda de pacotes"
        description="Executa ICMP real via ping.exe do Windows sem alterar nenhuma configuração do adaptador."
        actions={
          <Checkbox
            label="Ocultar IP/MAC/hostname ao exportar JSON"
            checked={redactExport}
            onChange={(e) => setRedactExport(e.target.checked)}
          />
        }
        className="space-y-3"
      >
        <div className="flex items-center gap-1.5 flex-wrap">
          {QUICK_TARGETS.map((qt) => (
            <Button
              key={qt.value}
              size="sm"
              variant={target === qt.value ? 'secondary' : 'ghost'}
              aria-pressed={target === qt.value}
              onClick={() => setTarget(qt.value)}
            >
              {qt.label}
            </Button>
          ))}
        </div>

        <div className="flex items-end gap-2 flex-wrap">
          <div className="flex-1 min-w-[200px]">
            <TextField
              label="Destino (IP ou domínio)"
              value={target}
              onChange={(e) => setTarget(e.target.value)}
              placeholder="Ex.: 1.1.1.1 ou cloudflare.com"
              className="mono-num"
            />
          </div>
          <Select
            label="Pacotes"
            value={String(count)}
            onChange={(e) => setCount(Number(e.target.value))}
            options={PACKET_OPTIONS}
          />
          <Button
            size="sm"
            variant="primary"
            loading={pinging}
            disabled={!target.trim()}
            icon={<Play className="w-3.5 h-3.5" />}
            onClick={() => void handlePing()}
          >
            {pinging ? 'Testando…' : 'Executar teste'}
          </Button>
        </div>

        {pingResult && (
          <pre className="p-3 rounded-[var(--radius-control)] bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[11px] text-[var(--text-secondary)] overflow-x-auto max-h-48 mono-num">
            {pingResult.rawOutput}
          </pre>
        )}
      </Panel>

      <Panel title="Adaptadores de rede" padded={false}>
        {report && report.adapters.length > 0 ? (
          <List ariaLabel="Adaptadores de rede" className="border-0">
            {report.adapters.map((a) => {
              const isUp = a.status.toLowerCase() === 'up';
              return (
                <ListRow key={`${a.name}-${a.macAddress ?? ''}`} className="flex-col items-stretch gap-1.5 py-3 px-4">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-[12.5px] font-semibold text-[var(--text-primary)] truncate">{a.name}</div>
                    <span
                      className={`text-[11px] px-2 py-0.5 rounded-[var(--radius-control)] shrink-0 ${
                        isUp
                          ? 'bg-[var(--risk-safe-bg)] text-[var(--risk-safe)]'
                          : 'bg-[var(--bg-elevated)] text-[var(--text-muted)]'
                      }`}
                    >
                      {a.status} {a.linkSpeed ? `• ${a.linkSpeed}` : ''}
                    </span>
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)] truncate">{a.description}</div>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-x-4 gap-y-1 pt-1 text-[11px] mono-num">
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
                    <div className="col-span-2 md:col-span-4">
                      <span className="text-[var(--text-muted)]">DNS: </span>
                      {a.dnsServers.length > 0 ? a.dnsServers.join(', ') : UNAVAILABLE}
                    </div>
                  </div>
                </ListRow>
              );
            })}
          </List>
        ) : (
          <div className="p-4">
            <EmptyState
              icon={<Network className="w-5 h-5" />}
              title={loading ? 'Consultando adaptadores de rede…' : 'Nenhum adaptador encontrado'}
              description="Atualize a leitura para consultar novamente as interfaces de rede do Windows."
              actionLabel={loading ? undefined : 'Atualizar rede'}
              onAction={loading ? undefined : () => void loadInfo()}
            />
          </div>
        )}
      </Panel>
    </div>
  );
}

function NetStatCell({ label, value, detail }: { label: string; value: string; detail: string }) {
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
