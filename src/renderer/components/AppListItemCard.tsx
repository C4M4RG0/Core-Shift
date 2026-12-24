import { useEffect, useRef, useState, type ReactNode } from 'react';
import { copyTextToClipboard } from '@renderer/lib/clipboard';
import { Check, ChevronDown, ChevronRight, Copy, Package } from 'lucide-react';
import { Button, ListRow } from '@renderer/components/ui';

export type AppBadgeTone = 'neutral' | 'accent' | 'safe' | 'moderate' | 'danger';

export interface AppCardBadge {
  label: string;
  tone?: AppBadgeTone;
  /** Compatibilidade com chamadores existentes (mapeado para classes de token). */
  color?: string;
  bg?: string;
}

export interface AppCardDetailRow {
  label: string;
  value: string | null | undefined;
  mono?: boolean;
  copyable?: boolean;
}

export interface AppListItemCardProps {
  iconAppId?: string | null;
  hasIconCandidate?: boolean;
  displayName: string;
  packageName: string;
  packageType: string;
  originLabel: string;
  codeId?: string | null;
  versionLabel: string;
  badges?: AppCardBadge[];
  changeNote?: ReactNode;
  details?: AppCardDetailRow[];
  leading?: ReactNode;
  actions?: ReactNode;
  highlighted?: boolean;
  muted?: boolean;
  onRowClick?: () => void;
}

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

function resolveBadgeClass(b: AppCardBadge): string {
  if (b.tone === 'accent' || b.color?.includes('--accent')) {
    return 'bg-[var(--accent-soft)] text-[var(--accent)]';
  }
  if (b.tone === 'safe' || b.color?.includes('--ok') || b.color?.includes('--risk-safe')) {
    return 'bg-[var(--risk-safe-bg)] text-[var(--risk-safe)]';
  }
  if (b.tone === 'moderate' || b.color?.includes('--warn') || b.color?.includes('--risk-moderate')) {
    return 'bg-[var(--risk-moderate-bg)] text-[var(--risk-moderate)]';
  }
  if (b.tone === 'danger' || b.color?.includes('--danger') || b.color?.includes('--risk-experimental')) {
    return 'bg-[var(--risk-experimental-bg)] text-[var(--risk-experimental)]';
  }
  return 'bg-[var(--bg-elevated)] text-[var(--text-secondary)]';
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
  changeNote,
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
    void copyTextToClipboard(val).then((res) => {
      if (res.ok) {
        setCopiedKey(key);
        setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1800);
      }
    });
  };

  const visibleDetails = details.filter((d, idx, arr) => {
    const val = d.value?.trim();
    if (!val) return false;
    return arr.findIndex((other) => other.label === d.label && other.value?.trim() === val) === idx;
  });

  const initialLetter = (displayName.trim()[0] ?? '?').toUpperCase();

  return (
    <div ref={cardRef}>
      <ListRow
        selected={highlighted}
        onClick={onRowClick}
        className={`flex-col items-stretch gap-2 py-3 px-4 text-[12.5px] ${
          onRowClick ? 'cursor-pointer' : ''
        } ${muted ? 'opacity-70' : ''}`}
      >
        <div className="flex items-start justify-between gap-3 flex-wrap sm:flex-nowrap">
          <div className="flex items-start gap-3 min-w-0 flex-1">
            {leading && (
              <div className="pt-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                {leading}
              </div>
            )}

            <div
              className="w-9 h-9 rounded-[var(--radius-control)] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] flex items-center justify-center shrink-0 overflow-hidden"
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
                    <span className="text-[12.5px] font-bold">{initialLetter}</span>
                  ) : (
                    <Package className="w-4 h-4" />
                  )}
                </div>
              )}
            </div>

            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-semibold text-[14px] text-[var(--text-primary)] break-words">
                  {displayName}
                </span>
                {badges.map((b, i) => (
                  <span
                    key={`${b.label}-${i}`}
                    className={`px-2 py-0.5 rounded-[var(--radius-control)] text-[11px] font-medium shrink-0 ${resolveBadgeClass(
                      b
                    )}`}
                  >
                    {b.label}
                  </span>
                ))}
              </div>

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
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`Copiar ID ${codeId}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          copyValue('main-id', codeId);
                        }}
                        className="h-5 px-1 text-[11px]"
                        icon={
                          copiedKey === 'main-id' ? (
                            <Check className="w-3 h-3 text-[var(--ok)]" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )
                        }
                      >
                        {copiedKey === 'main-id' ? 'Copiado' : 'Copiar'}
                      </Button>
                    </span>
                  </>
                )}
                <span className="text-[var(--text-muted)]">·</span>
                <span>
                  <span className="text-[var(--text-muted)]">Versão:</span>{' '}
                  <span className="mono-num">{versionLabel}</span>
                </span>
              </div>

              {changeNote && <div className="pt-0.5">{changeNote}</div>}

              {visibleDetails.length > 0 && (
                <div className="pt-0.5">
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-expanded={expanded}
                    onClick={(e) => {
                      e.stopPropagation();
                      setExpanded((prev) => !prev);
                    }}
                    icon={expanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                    className="h-6 px-1.5 text-[11px] text-[var(--accent)]"
                  >
                    {expanded ? 'Ocultar detalhes' : 'Ver detalhes'}
                  </Button>
                </div>
              )}
            </div>
          </div>

          {actions && (
            <div className="flex items-center gap-2 shrink-0 self-start" onClick={(e) => e.stopPropagation()}>
              {actions}
            </div>
          )}
        </div>

        {expanded && visibleDetails.length > 0 && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="pt-2.5 border-t border-[var(--border-subtle)] grid grid-cols-1 md:grid-cols-2 gap-x-4 gap-y-1.5 text-[11px]"
          >
            {visibleDetails.map((row) => (
              <div key={row.label} className="min-w-0 flex items-center gap-1.5 break-all">
                <span className="text-[var(--text-muted)] shrink-0">{row.label}:</span>
                <span className={`${row.mono ? 'mono-num' : ''} text-[var(--text-primary)] selectable flex-1`}>
                  {row.value}
                </span>
                {row.copyable && row.value && (
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={`Copiar ${row.label}`}
                    onClick={() => copyValue(row.label, row.value!)}
                    className="h-5 px-1 text-[11px] shrink-0"
                    icon={
                      copiedKey === row.label ? (
                        <Check className="w-3 h-3 text-[var(--ok)]" />
                      ) : (
                        <Copy className="w-3 h-3" />
                      )
                    }
                  >
                    {copiedKey === row.label ? 'Copiado' : 'Copiar'}
                  </Button>
                )}
              </div>
            ))}
          </div>
        )}
      </ListRow>
    </div>
  );
}
