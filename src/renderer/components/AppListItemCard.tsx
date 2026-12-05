import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Package
} from 'lucide-react';

export interface AppCardBadge {
  label: string;
  color: string;
  bg?: string;
}

export interface AppCardDetailRow {
  label: string;
  value: string | null | undefined;
  mono?: boolean;
  copyable?: boolean;
}

export interface AppListItemCardProps {
  /** ID do aplicativo no inventário (usado para carregar ícone em segundo plano quando iconAppId for informado). */
  iconAppId?: string | null;
  hasIconCandidate?: boolean;
  displayName: string;
  /** Nome do pacote no Windows / registro (sempre visível na linha de metadados). */
  packageName: string;
  packageType: string;
  originLabel: string;
  codeId?: string | null;
  versionLabel: string;
  badges?: AppCardBadge[];
  details?: AppCardDetailRow[];
  /** Controle opcional à esquerda (ex.: checkbox de seleção). */
  leading?: ReactNode;
  /** Ações à direita (ex.: Remover, Selecionar, etc.). */
  actions?: ReactNode;
  highlighted?: boolean;
  muted?: boolean;
  onRowClick?: () => void;
}

// Cache simples no renderer para evitar chamadas IPC repetidas ao filtrar/trocar de aba
const rendererIconCache = new Map<string, string | null>();
const MAX_RENDERER_CACHE = 300;

function setRendererIconCache(key: string, val: string | null) {
  if (rendererIconCache.has(key)) rendererIconCache.delete(key);
  else if (rendererIconCache.size >= MAX_RENDERER_CACHE) {
    const oldest = rendererIconCache.keys().next().value;
    if (oldest !== undefined) rendererIconCache.delete(oldest);
  }
  rendererIconCache.set(key, val);
}

export function AppListItemCard({
  iconAppId,
  hasIconCandidate = false,
  displayName,
  packageName,
  packageType,
  originLabel,
  codeId,
  versionLabel,
  badges = [],
  details = [],
  leading,
  actions,
  highlighted = false,
  muted = false,
  onRowClick
}: AppListItemCardProps) {
  const [expanded, setExpanded] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [iconUrl, setIconUrl] = useState<string | null>(() =>
    iconAppId && rendererIconCache.has(iconAppId) ? rendererIconCache.get(iconAppId) ?? null : null
  );
  const cardRef = useRef<HTMLDivElement | null>(null);

  // Carrega ícone em segundo plano somente quando o cartão entra na área visível
  useEffect(() => {
    if (!iconAppId || !hasIconCandidate) return;
    if (rendererIconCache.has(iconAppId)) {
      setIconUrl(rendererIconCache.get(iconAppId) ?? null);
      return;
    }

    let cancelled = false;
    const el = cardRef.current;

    const loadIcon = () => {
      void window.coreshift.management
        .resolveAppIcon(iconAppId)
        .then((res) => {
          setRendererIconCache(iconAppId, res.dataUrl);
          if (!cancelled) setIconUrl(res.dataUrl);
        })
        .catch(() => {
          setRendererIconCache(iconAppId, null);
        });
    };

    if (typeof IntersectionObserver !== 'undefined' && el) {
      const obs = new IntersectionObserver(
        (entries) => {
          if (entries.some((e) => e.isIntersecting)) {
            obs.disconnect();
            loadIcon();
          }
        },
        { rootMargin: '120px' }
      );
      obs.observe(el);
      return () => {
        cancelled = true;
        obs.disconnect();
      };
    }

    loadIcon();
    return () => {
      cancelled = true;
    };
  }, [iconAppId, hasIconCandidate]);

  const copyValue = (key: string, val: string) => {
    void navigator.clipboard.writeText(val).then(() => {
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1800);
    });
  };

  // Remove detalhes vazios ou duplicados com mesmo rótulo/valor
  const visibleDetails = details.filter((d, idx, arr) => {
    const val = d.value?.trim();
    if (!val) return false;
    return arr.findIndex((other) => other.label === d.label && other.value?.trim() === val) === idx;
  });

  const initialLetter = (displayName.trim()[0] ?? '?').toUpperCase();

  return (
    <div
      ref={cardRef}
      onClick={onRowClick}
      className={`card p-3.5 text-xs transition-colors ${
        onRowClick ? 'cursor-pointer hover:border-[var(--accent)]' : ''
      } ${muted ? 'opacity-70' : ''}`}
      style={{
        borderColor: highlighted ? 'var(--accent)' : undefined
      }}
    >
      <div className="flex items-start justify-between gap-3 flex-wrap sm:flex-nowrap">
        <div className="flex items-start gap-3 min-w-0 flex-1">
          {leading && (
            <div className="pt-1 shrink-0" onClick={(e) => e.stopPropagation()}>
              {leading}
            </div>
          )}

          {/* Ícone do aplicativo ou fallback neutro */}
          <div
            className="w-9 h-9 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] flex items-center justify-center shrink-0 overflow-hidden"
            aria-hidden="true"
          >
            {iconUrl ? (
              <img
                src={iconUrl}
                alt=""
                className="w-7 h-7 object-contain"
                loading="lazy"
                onError={() => setIconUrl(null)}
              />
            ) : (
              <div className="flex flex-col items-center justify-center text-[var(--text-muted)]">
                {/[A-Z0-9]/.test(initialLetter) ? (
                  <span className="text-xs font-bold">{initialLetter}</span>
                ) : (
                  <Package className="w-4 h-4" />
                )}
              </div>
            )}
          </div>

          {/* Nível 1 (Nome + estado) e Nível 2 (Metadados sempre visíveis) */}
          <div className="min-w-0 flex-1 space-y-1">
            {/* Linha principal */}
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-semibold text-[13px] text-[var(--text-primary)] break-words">
                {displayName}
              </span>
              {badges.map((b, i) => (
                <span
                  key={`${b.label}-${i}`}
                  className="px-2 py-0.5 rounded-md text-[10px] font-medium shrink-0"
                  style={{
                    color: b.color,
                    backgroundColor: b.bg ?? 'var(--bg-elevated)'
                  }}
                >
                  {b.label}
                </span>
              ))}
            </div>

            {/* Linha de metadados — sempre visível, legível e com quebra limpa */}
            <div className="text-[11px] text-[var(--text-secondary)] flex items-center gap-x-2.5 gap-y-1 flex-wrap break-all">
              <span>
                <span className="text-[var(--text-muted)]">Pacote no Windows:</span>{' '}
                <span className="mono-num text-[var(--text-primary)]">{packageName}</span>
              </span>
              <span className="text-[var(--text-muted)]">·</span>
              <span>
                <span className="text-[var(--text-muted)]">Tipo:</span> {packageType}
              </span>
            </div>

            <div className="text-[11px] text-[var(--text-secondary)] flex items-center gap-x-2.5 gap-y-1 flex-wrap break-all">
              <span>
                <span className="text-[var(--text-muted)]">Origem:</span> {originLabel}
              </span>
              {codeId && (
                <>
                  <span className="text-[var(--text-muted)]">·</span>
                  <span className="inline-flex items-center gap-1">
                    <span className="text-[var(--text-muted)]">ID:</span>{' '}
                    <span className="mono-num text-[var(--text-primary)]">{codeId}</span>
                    <button
                      type="button"
                      title="Copiar identificador completo"
                      aria-label={`Copiar ID ${codeId}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        copyValue('main-id', codeId);
                      }}
                      className="cs-focus-ring inline-flex items-center p-0.5 rounded text-[var(--text-muted)] hover:text-[var(--accent)] cursor-pointer"
                    >
                      {copiedKey === 'main-id' ? (
                        <Check className="w-3 h-3 text-[var(--ok)]" />
                      ) : (
                        <Copy className="w-3 h-3" />
                      )}
                    </button>
                  </span>
                </>
              )}
              <span className="text-[var(--text-muted)]">·</span>
              <span>
                <span className="text-[var(--text-muted)]">Versão:</span>{' '}
                <span className="mono-num">{versionLabel}</span>
              </span>
            </div>

            {/* Gatilho de detalhes expansíveis */}
            {visibleDetails.length > 0 && (
              <div className="pt-0.5">
                <button
                  type="button"
                  aria-expanded={expanded}
                  onClick={(e) => {
                    e.stopPropagation();
                    setExpanded((prev) => !prev);
                  }}
                  className="cs-focus-ring inline-flex items-center gap-1 text-[11px] font-medium text-[var(--accent-text)] hover:underline cursor-pointer rounded px-0.5"
                >
                  {expanded ? (
                    <ChevronDown className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronRight className="w-3.5 h-3.5" />
                  )}
                  {expanded ? 'Ocultar detalhes' : 'Ver detalhes'}
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Ações à direita */}
        {actions && (
          <div
            className="flex items-center gap-2 shrink-0 self-start"
            onClick={(e) => e.stopPropagation()}
          >
            {actions}
          </div>
        )}
      </div>

      {/* Painel de detalhes expansíveis */}
      {expanded && visibleDetails.length > 0 && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="mt-2.5 pt-2.5 border-t border-[var(--border-subtle)] grid grid-cols-1 md:grid-cols-2 gap-x-4 gap-y-1.5 text-[11px]"
        >
          {visibleDetails.map((row) => (
            <div key={row.label} className="min-w-0 flex items-start gap-1.5 break-all">
              <span className="text-[var(--text-muted)] shrink-0">{row.label}:</span>
              <span className={`${row.mono ? 'mono-num' : ''} text-[var(--text-primary)] selectable flex-1`}>
                {row.value}
              </span>
              {row.copyable && row.value && (
                <button
                  type="button"
                  title={`Copiar ${row.label}`}
                  onClick={() => copyValue(row.label, row.value!)}
                  className="cs-focus-ring inline-flex items-center p-0.5 rounded text-[var(--text-muted)] hover:text-[var(--accent)] cursor-pointer shrink-0"
                >
                  {copiedKey === row.label ? (
                    <Check className="w-3 h-3 text-[var(--ok)]" />
                  ) : (
                    <Copy className="w-3 h-3" />
                  )}
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
