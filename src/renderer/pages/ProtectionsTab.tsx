import { useEffect, useState } from 'react';
import { ExternalLink, RefreshCw, ShieldCheck } from 'lucide-react';
import type { WindowsSettingsUri } from '@shared/constants/app';
import type { ProtectionsReport, ProtectionState } from '@shared/types/protections';
import { Button, Panel, Toast } from '@renderer/components/ui';
import { formatDateTime } from '@renderer/lib/format';

const STATE_META: Record<ProtectionState, { label: string; className: string }> = {
  enabled: { label: 'Habilitado', className: 'bg-[var(--risk-safe-bg)] text-[var(--risk-safe)]' },
  disabled: { label: 'Desabilitado', className: 'bg-[var(--risk-experimental-bg)] text-[var(--risk-experimental)]' },
  absent: { label: 'Recurso ausente', className: 'bg-[var(--neutral-bg)] text-[var(--text-secondary)]' },
  'access-denied': { label: 'Sem permissão', className: 'bg-[var(--risk-moderate-bg)] text-[var(--risk-moderate)]' },
  unavailable: { label: 'Consulta indisponível', className: 'bg-[var(--neutral-bg)] text-[var(--text-muted)]' }
};

export function ProtectionsTab() {
  const [report, setReport] = useState<ProtectionsReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await window.coreshift.protections.check();
      setReport(data);
    } catch {
      setError('Não foi possível consultar o estado das proteções do Windows. Tente verificar novamente.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const openSettings = (uri: string | null) => {
    if (!uri) return;
    void window.coreshift.protections.openSettings(uri as WindowsSettingsUri);
  };

  return (
    <div className="space-y-4">
      <Panel className="border-[var(--accent-border)] bg-[var(--accent-soft)]">
        <div className="flex items-center justify-between gap-3 flex-wrap text-[12.5px]">
          <div className="flex items-start gap-2.5 flex-1 min-w-0">
            <ShieldCheck className="w-4 h-4 mt-0.5 shrink-0 text-[var(--accent)]" aria-hidden="true" />
            <div className="text-[var(--text-secondary)]">
              <strong className="text-[var(--text-primary)]">Verificação somente leitura:</strong> nenhuma proteção é
              alterada e nenhuma chave de recuperação, credencial ou segredo é coletado. Ausência de permissão aparece
              como <em>Sem permissão</em> e nunca como proteção desabilitada.
            </div>
          </div>
          <Button
            size="sm"
            variant="secondary"
            loading={loading}
            icon={<RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />}
            onClick={() => void load()}
          >
            Verificar novamente
          </Button>
        </div>
      </Panel>

      {error && <Toast tone="danger" message={error} onDismiss={() => setError(null)} />}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
        {(report?.items ?? []).map((item) => {
          const meta = STATE_META[item.state];
          return (
            <Panel key={item.id} className="space-y-3 text-[12.5px]">
              <div className="flex items-start justify-between gap-2">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-semibold text-[14px] text-[var(--text-primary)]">{item.name}</span>
                    <span className={`px-2 py-0.5 rounded-[var(--radius-control)] text-[11px] font-medium ${meta.className}`}>
                      {meta.label}
                    </span>
                  </div>
                  <p className="text-[var(--text-secondary)]">{item.summary}</p>
                </div>

                {item.windowsSettingsUri && (
                  <Button
                    size="sm"
                    variant="secondary"
                    icon={<ExternalLink className="w-3 h-3" />}
                    onClick={() => openSettings(item.windowsSettingsUri)}
                  >
                    Abrir configurações
                  </Button>
                )}
              </div>

              {item.details.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 border-t border-[var(--border-subtle)]">
                  {item.details.map((d, idx) => (
                    <div
                      key={idx}
                      className="px-2.5 py-1.5 rounded-[var(--radius-control)] bg-[var(--bg-elevated)] border border-[var(--border-subtle)] flex items-center justify-between gap-2"
                    >
                      <span className="text-[var(--text-muted)]">{d.label}</span>
                      <span className="mono-num font-medium">{d.value}</span>
                    </div>
                  ))}
                </div>
              )}

              <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)] pt-1 border-t border-[var(--border-subtle)]">
                <span>Fonte: {item.source}</span>
                <span className="mono-num">Leitura: {formatDateTime(item.checkedAt)}</span>
              </div>
            </Panel>
          );
        })}
      </div>

      {loading && !report && (
        <Panel className="text-center text-[12.5px] text-[var(--text-muted)]">
          Consultando estado das proteções do Windows…
        </Panel>
      )}
    </div>
  );
}
