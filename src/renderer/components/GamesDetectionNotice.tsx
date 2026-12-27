import { AlertTriangle, RefreshCw } from 'lucide-react';
import type { GamesDetectionState } from '@shared/types/gaming';
import { Button } from '@renderer/components/ui';
import { failedSectionsLabel } from '@renderer/lib/gaming-messages';

export interface GamesDetectionNoticeProps {
  detection: GamesDetectionState;
  loading: boolean;
  onRescan: () => void;
}

/** Diferencia "a detecção falhou" de "nenhum jogo instalado". */
export function GamesDetectionNotice({ detection, loading, onRescan }: GamesDetectionNoticeProps) {
  if (detection.status === 'ok') return null;
  const failed = detection.status === 'failed';
  return (
    <div
      role="status"
      className="p-3 rounded-[var(--radius-control)] border border-[var(--warn)] bg-[var(--bg-elevated)] text-[12.5px] flex items-start gap-2 flex-wrap"
    >
      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[var(--warn)]" aria-hidden="true" />
      <div className="min-w-0 flex-1 space-y-0.5">
        <div className="font-semibold text-[var(--text-primary)]">
          {failed ? 'A detecção de jogos falhou' : 'Parte da detecção falhou'}
        </div>
        <div className="text-[var(--text-secondary)]">
          {failed
            ? 'O Windows não respondeu à consulta. Isso não significa que não há jogos instalados. Os perfis salvos continuam disponíveis abaixo.'
            : `Não foi possível ler: ${failedSectionsLabel(detection.failedSections)}. Os demais resultados são válidos.`}
        </div>
      </div>
      <Button
        size="sm"
        variant="secondary"
        loading={loading}
        icon={<RefreshCw className="w-3.5 h-3.5" />}
        onClick={onRescan}
      >
        Reescanear
      </Button>
    </div>
  );
}
