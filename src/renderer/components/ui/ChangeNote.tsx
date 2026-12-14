import type { RestartRequirement } from '@shared/types/optimization';

export interface ChangeNoteProps {
  reversible: boolean;
  restart?: RestartRequirement;
  /** Campo opcional: quando true, exibe "Reduz a proteção" em vermelho. */
  reducesProtection?: boolean;
  className?: string;
}

const RESTART_LABELS: Record<Exclude<RestartRequirement, 'none'>, string> = {
  explorer: 'Exige reinício do Explorer',
  logoff: 'Exige encerrar sessão',
  reboot: 'Exige reinício'
};

export function ChangeNote({
  reversible,
  restart = 'none',
  reducesProtection = false,
  className = ''
}: ChangeNoteProps) {
  const items: Array<{ text: string; danger: boolean }> = [];

  if (reversible) {
    items.push({ text: 'Reversível', danger: false });
  } else {
    items.push({ text: 'Não reversível', danger: true });
  }

  if (restart !== 'none') {
    items.push({ text: RESTART_LABELS[restart], danger: false });
  }

  if (reducesProtection) {
    items.push({ text: 'Reduz a proteção', danger: true });
  }

  return (
    <div className={`flex items-center flex-wrap gap-x-2 gap-y-0.5 text-[11px] ${className}`.trim()}>
      {items.map((item, idx) => (
        <span key={item.text} className="inline-flex items-center gap-2">
          {idx > 0 && (
            <span aria-hidden="true" className="text-[var(--text-muted)]">
              •
            </span>
          )}
          <span
            className={
              item.danger
                ? 'font-medium text-[var(--risk-experimental)]'
                : 'text-[var(--text-muted)]'
            }
          >
            {item.text}
          </span>
        </span>
      ))}
    </div>
  );
}
