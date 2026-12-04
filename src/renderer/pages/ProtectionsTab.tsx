import { useEffect, useState } from 'react';
import { ExternalLink, RefreshCw, ShieldCheck } from 'lucide-react';
import type { WindowsSettingsUri } from '@shared/constants/app';
import type { ProtectionsReport, ProtectionState } from '@shared/types/protections';
import { formatDateTime } from '@renderer/lib/format';

const STATE_META: Record<ProtectionState, { label: string; bg: string; color: string }> = {
  enabled: { label: 'Habilitado', bg: 'rgba(52, 211, 153, 0.14)', color: '#34d399' },
  disabled: { label: 'Desabilitado', bg: 'rgba(244, 63, 94, 0.16)', color: '#f43f5e' },
  absent: { label: 'Recurso ausente', bg: 'rgba(148, 163, 184, 0.16)', color: 'var(--text-secondary)' },
  'access-denied': { label: 'Sem permissão', bg: 'rgba(245, 165, 36, 0.16)', color: '#f5a524' },
  unavailable: { label: 'Consulta indisponível', bg: 'rgba(148, 163, 184, 0.14)', color: 'var(--text-muted)' }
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
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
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
      <div
        className="card p-3.5 flex items-center justify-between gap-3 flex-wrap text-xs"
        style={{ borderColor: 'var(--accent-border)', backgroundColor: 'var(--accent-soft)' }}
      >
        <div className="flex items-start gap-2.5">
          <ShieldCheck className="w-4 h-4 mt-0.5 shrink-0 text-[var(--accent)]" />
          <div className="text-[var(--text-secondary)]">
            <strong className="text-[var(--text-primary)]">Verificação somente leitura:</strong> nenhuma proteção é
            alterada e nenhuma chave de recuperação, credencial ou segredo é coletado. Ausência de permissão aparece
            como <em>Sem permissão</em> e nunca como proteção desabilitada.
          </div>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] cursor-pointer disabled:opacity-50 shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Verificar novamente
        </button>
      </div>

      {error && <div className="card p-3 text-xs text-[var(--danger)] border-[var(--danger)]">{error}</div>}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
        {(report?.items ?? []).map((item) => {
          const meta = STATE_META[item.state];
          return (
            <div key={item.id} className="card p-4 space-y-3 text-xs">
              <div className="flex items-start justify-between gap-2">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-semibold text-sm">{item.name}</span>
                    <span
                      className="px-2 py-0.5 rounded-full text-[11px] font-medium"
                      style={{ backgroundColor: meta.bg, color: meta.color }}
                    >
                      {meta.label}
                    </span>
                  </div>
                  <p className="text-[var(--text-secondary)]">{item.summary}</p>
                </div>

                {item.windowsSettingsUri && (
                  <button
                    type="button"
                    onClick={() => openSettings(item.windowsSettingsUri)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[11px] text-[var(--accent)] hover:bg-[var(--bg-hover)] cursor-pointer shrink-0"
                  >
                    Configurações
                    <ExternalLink className="w-3 h-3" />
                  </button>
                )}
              </div>

              {item.details.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 border-t border-[var(--border-subtle)]">
                  {item.details.map((d, idx) => (
                    <div key={idx} className="card-elevated px-2.5 py-1.5 flex items-center justify-between gap-2">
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
            </div>
          );
        })}
      </div>

      {loading && !report && (
        <div className="card p-6 text-center text-xs text-[var(--text-muted)]">
          Consultando estado das proteções do Windows…
        </div>
      )}
    </div>
  );
}
