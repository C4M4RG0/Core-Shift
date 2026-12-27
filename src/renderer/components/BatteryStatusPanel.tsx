import { Info, RefreshCw } from 'lucide-react';
import type { BatteryStatusKind } from '@shared/types/battery-sleep';
import { Button, Panel } from '@renderer/components/ui';

const TITLES: Record<Exclude<BatteryStatusKind, 'ok'>, string> = {
  'desktop-no-battery': 'Dispositivo desktop — bateria não aplicável',
  'no-battery': 'Nenhuma bateria encontrada',
  'invalid-zero': 'Leitura de capacidade zero ou inválida detectada',
  'missing-readings': 'Leituras de desgaste da bateria indisponíveis',
  'access-denied': 'Permissão insuficiente para leitura avançada da bateria',
  unavailable: 'Não foi possível consultar a bateria'
};

export interface BatteryStatusPanelProps {
  status: Exclude<BatteryStatusKind, 'ok'>;
  reason: string;
  loading: boolean;
  onRetry: () => void;
}

export function BatteryStatusPanel({ status, reason, loading, onRetry }: BatteryStatusPanelProps) {
  return (
    <Panel className="border-[var(--accent-border)] bg-[var(--accent-soft)]">
      <div className="flex items-start gap-3 text-[12.5px]">
        <Info className="w-4 h-4 mt-0.5 shrink-0 text-[var(--accent)]" aria-hidden="true" />
        <div className="space-y-1">
          <div className="font-semibold text-[var(--text-primary)]">{TITLES[status]}</div>
          <p className="text-[var(--text-secondary)]">{reason}</p>
          {status === 'unavailable' && (
            <Button
              size="sm"
              variant="secondary"
              loading={loading}
              icon={<RefreshCw className="w-3.5 h-3.5" />}
              onClick={onRetry}
            >
              Tentar de novo
            </Button>
          )}
        </div>
      </div>
    </Panel>
  );
}
