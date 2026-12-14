import { Construction } from 'lucide-react';
import type { NavItem } from '@renderer/lib/navigation';
import { Panel } from '@renderer/components/ui';

export function UnavailablePage({ item }: { item: NavItem }) {
  const Icon = item.icon;
  return (
    <div className="h-full flex items-center justify-center p-6">
      <Panel className="max-w-lg w-full p-6 text-center space-y-4">
        <div className="w-12 h-12 rounded-[var(--radius-container)] mx-auto flex items-center justify-center bg-[var(--accent-soft)] border border-[var(--accent-border)] text-[var(--accent)]">
          <Icon className="w-6 h-6" aria-hidden="true" />
        </div>

        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-1.5 text-[11px] px-2.5 py-0.5 rounded-[var(--radius-control)] bg-[var(--bg-elevated)] text-[var(--text-secondary)]">
            <Construction className="w-3.5 h-3.5" aria-hidden="true" />
            Módulo indisponível • Previsto para v{item.plannedVersion ?? 'futura'}
          </div>
          <h2 className="text-[17px] font-semibold text-[var(--text-primary)]">{item.label}</h2>
          <p className="text-[12.5px] text-[var(--text-secondary)] leading-relaxed">
            {item.plannedSummary ??
              'Este módulo ainda não foi implementado. O CoreShift não exibe dados simulados nem resultados fictícios.'}
          </p>
        </div>

        <div className="text-[11px] text-[var(--text-muted)] pt-2 border-t border-[var(--border-subtle)]">
          Acompanhe o planejamento completo em <code>ROADMAP.md</code>.
        </div>
      </Panel>
    </div>
  );
}
