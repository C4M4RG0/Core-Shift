import { useEffect, useRef, useState } from 'react';
import { Copy, Download, GitCompare, MoreHorizontal } from 'lucide-react';
import type { BackupSnapshotSummary } from '@shared/types/backup';
import { Button } from '@renderer/components/ui';

export interface SnapshotActionsMenuProps {
  snapshot: BackupSnapshotSummary;
  label?: string;
  onCompare: () => void;
  onExport: () => void;
  onCopy: (text: string, label: string) => void;
}

export function SnapshotActionsMenu({
  snapshot,
  label = 'Mais ações',
  onCompare,
  onExport,
  onCopy
}: SnapshotActionsMenuProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);

  useEffect(() => {
    if (!open) return;
    const onDocMouseDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onDocKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocMouseDown);
    document.addEventListener('keydown', onDocKeyDown);
    setTimeout(() => itemRefs.current[0]?.focus(), 0);
    return () => {
      document.removeEventListener('mousedown', onDocMouseDown);
      document.removeEventListener('keydown', onDocKeyDown);
    };
  }, [open]);

  const menuItems = [
    { label: 'Comparar atual', icon: <GitCompare className="w-3.5 h-3.5" />, action: onCompare },
    { label: 'Exportar (.json)', icon: <Download className="w-3.5 h-3.5" />, action: onExport },
    {
      label: 'Copiar ID',
      icon: <Copy className="w-3.5 h-3.5" />,
      action: () => onCopy(snapshot.id, 'ID do snapshot')
    },
    {
      label: 'Copiar SHA-256',
      icon: <Copy className="w-3.5 h-3.5" />,
      action: () => onCopy(snapshot.sha256, 'Hash SHA-256')
    }
  ];

  const handleItemKeyDown = (idx: number) => (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      itemRefs.current[(idx + 1) % menuItems.length]?.focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      itemRefs.current[(idx - 1 + menuItems.length) % menuItems.length]?.focus();
    } else if (e.key === 'Home') {
      e.preventDefault();
      itemRefs.current[0]?.focus();
    } else if (e.key === 'End') {
      e.preventDefault();
      itemRefs.current[menuItems.length - 1]?.focus();
    }
  };

  return (
    <div ref={containerRef} className="relative">
      <Button
        size="sm"
        variant="secondary"
        aria-haspopup="menu"
        aria-expanded={open}
        icon={<MoreHorizontal className="w-3.5 h-3.5" />}
        onClick={() => setOpen((v) => !v)}
      >
        {label}
      </Button>
      {open && (
        <div
          role="menu"
          aria-label={`Mais ações para ${snapshot.id}`}
          className="absolute right-0 mt-1 z-30 min-w-[180px] rounded-[var(--radius-control)] border border-[var(--border-strong)] bg-[var(--bg-surface)] py-1 shadow-lg"
        >
          {menuItems.map((mi, idx) => (
            <Button
              key={mi.label}
              ref={(el) => {
                itemRefs.current[idx] = el;
              }}
              size="sm"
              variant="ghost"
              role="menuitem"
              icon={mi.icon}
              onKeyDown={handleItemKeyDown(idx)}
              onClick={() => {
                setOpen(false);
                mi.action();
              }}
              className="w-full justify-start rounded-none px-3 text-[12px]"
            >
              {mi.label}
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}
