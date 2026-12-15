import type { DebloatRestorationClass } from '@shared/types/debloat-backup';
import type { RestartRequirement } from '@shared/types/optimization';

export interface ChangeNoteProps {
  reversible?: boolean;
  /** Classe de restauração do Debloat (exibida no lugar de Reversível/Não reversível quando informada). */
  restorationClass?: DebloatRestorationClass;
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

const RESTORATION_CLASS_META: Record<DebloatRestorationClass, { text: string; tone: 'safe' | 'moderate' | 'danger' }> = {
  local: { text: 'Restauração local (sem internet)', tone: 'safe' },
  internet: { text: 'Reinstalação pela internet', tone: 'moderate' },
  manual: { text: 'Sem restauração automática', tone: 'danger' }
};

export function ChangeNote({
  reversible = true,
  restorationClass,
  restart = 'none',
  reducesProtection = false,
  className = ''
}: ChangeNoteProps) {
  const items: Array<{ text: string; tone: 'neutral' | 'safe' | 'moderate' | 'danger' }> = [];

  if (restorationClass) {
    items.push(RESTORATION_CLASS_META[restorationClass]);
  } else if (reversible) {
    items.push({ text: 'Reversível', tone: 'neutral' });
  } else {
    items.push({ text: 'Não reversível', tone: 'danger' });
  }

  if (restart !== 'none') {
    items.push({ text: RESTART_LABELS[restart], tone: 'neutral' });
  }

  if (reducesProtection) {
    items.push({ text: 'Reduz a proteção', tone: 'danger' });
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
              item.tone === 'danger'
                ? 'font-medium text-[var(--risk-experimental)]'
                : item.tone === 'moderate'
                  ? 'font-medium text-[var(--warn)]'
                  : item.tone === 'safe'
                    ? 'font-medium text-[var(--risk-safe)]'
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
