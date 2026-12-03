import { Construction } from 'lucide-react';
import type { NavItem } from '@renderer/lib/navigation';

export function UnavailablePage({ item }: { item: NavItem }) {
  const Icon = item.icon;
  return (
    <div className="h-full flex items-center justify-center p-6">
      <div className="card max-w-lg w-full p-6 text-center space-y-4">
        <div
          className="w-12 h-12 rounded-xl mx-auto flex items-center justify-center"
          style={{
            backgroundColor: 'var(--accent-soft)',
            border: '1px solid var(--accent-border)',
            color: 'var(--accent)'
          }}
        >
          <Icon className="w-6 h-6" />
        </div>

        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-1.5 text-[11px] px-2.5 py-0.5 rounded-full bg-[var(--bg-elevated)] text-[var(--text-secondary)]">
            <Construction className="w-3.5 h-3.5" />
            Módulo indisponível na v0.1.0 • Previsto para v{item.plannedVersion ?? 'futura'}
          </div>
          <h2 className="text-base font-semibold">{item.label}</h2>
          <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
            {item.plannedSummary ??
              'Este módulo ainda não foi implementado. O CoreShift não exibe dados simulados nem resultados fictícios.'}
          </p>
        </div>

        <div className="text-[11px] text-[var(--text-muted)] pt-2 border-t border-[var(--border-subtle)]">
          Acompanhe o planejamento completo em <code>ROADMAP.md</code>.
        </div>
      </div>
    </div>
  );
}
