import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { truncateRegistryText } from '@shared/lib/registry-format';
import type { SnapshotDriftStatus } from '@shared/types/backup';
import { Button } from '@renderer/components/ui';
import { copyTextToClipboard } from '@renderer/lib/clipboard';

export function formatRevertedDatePt(ts: number): string {
  const d = new Date(ts);
  const date = d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
  const time = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  return `Revertida em ${date} às ${time}`;
}

export function CopyTextButton({
  text,
  label = 'Copiar',
  ariaLabel
}: {
  text: string;
  label?: string;
  ariaLabel?: string;
}) {
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);

  const handleCopy = async () => {
    const res = await copyTextToClipboard(text);
    if (res.ok) {
      setCopyFailed(false);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } else {
      setCopied(false);
      setCopyFailed(true);
      setTimeout(() => setCopyFailed(false), 2000);
    }
  };

  return (
    <Button
      size="sm"
      variant="ghost"
      aria-label={ariaLabel ?? label}
      onClick={() => void handleCopy()}
      className="h-[24px] px-1.5 text-[11px]"
      icon={copied ? <Check className="w-3 h-3 text-[var(--ok)]" /> : <Copy className="w-3 h-3" />}
    >
      {copied ? 'Copiado' : copyFailed ? 'Falha ao copiar' : label}
    </Button>
  );
}

export function RegistryValueCell({ value, accent = false }: { value: string; accent?: boolean }) {
  const { display, truncated, full } = truncateRegistryText(value, 48);
  const isSpecial = value === 'Não existe' || value === '(vazio)';
  return (
    <div className="inline-flex items-center gap-1 max-w-full">
      <span
        title={truncated ? full : undefined}
        className={`mono-num break-all ${
          accent
            ? 'text-[var(--accent)]'
            : isSpecial
              ? 'text-[var(--text-muted)] italic'
              : 'text-[var(--text-primary)]'
        }`}
      >
        {display}
      </span>
      {truncated && <CopyTextButton text={full} ariaLabel="Copiar valor completo" />}
    </div>
  );
}

const DRIFT_BADGE_META: Record<
  SnapshotDriftStatus,
  { label: string; bg: string; color: string }
> = {
  'matches-applied': {
    label: 'Igual ao aplicado',
    bg: 'var(--risk-safe-bg)',
    color: 'var(--risk-safe)'
  },
  'matches-original': {
    label: 'Igual ao original',
    bg: 'var(--neutral-bg)',
    color: 'var(--text-secondary)'
  },
  'reverted-matches-original': {
    label: 'Revertida, valor original',
    bg: 'var(--risk-safe-bg)',
    color: 'var(--risk-safe)'
  },
  'reverted-reapplied': {
    label: 'Reaplicada depois da reversão',
    bg: 'var(--risk-moderate-bg)',
    color: 'var(--risk-moderate)'
  },
  'externally-modified': {
    label: 'Alterado por outro programa',
    bg: 'var(--risk-moderate-bg)',
    color: 'var(--risk-moderate)'
  },
  'read-error': {
    label: 'Não foi possível ler',
    bg: 'var(--risk-experimental-bg)',
    color: 'var(--risk-experimental)'
  }
};

export function DriftStatusBadge({ status }: { status: SnapshotDriftStatus }) {
  const meta = DRIFT_BADGE_META[status];
  return (
    <span
      className="inline-flex items-center px-2 py-0.5 rounded-[var(--radius-control)] text-[11px] font-medium whitespace-nowrap"
      style={{ backgroundColor: meta.bg, color: meta.color }}
    >
      {meta.label}
    </span>
  );
}
