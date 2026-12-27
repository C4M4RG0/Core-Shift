import type { DeepCleanPurgeAllResult } from '@shared/types/deep-clean';
import { formatBytes } from './format';

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Separa sucesso total, parcial e nenhum removido; no parcial, as duas mensagens aparecem. */
export function quarantinePurgeMessages(res: DeepCleanPurgeAllResult): { info: string | null; error: string | null } {
  const removed = `${plural(res.purgedCount, 'item removido', 'itens removidos')} definitivamente (${formatBytes(res.freedBytes)} liberados).`;
  if (res.failedCount === 0) {
    return { info: res.purgedCount === 0 ? 'A quarentena já estava vazia.' : `Quarentena esvaziada: ${removed}`, error: null };
  }
  const reasons = [...new Set(res.failures.map((f) => f.reason))].slice(0, 3).join(' ');
  const kept = 'Os que falharam continuam na quarentena e podem ser restaurados ou removidos depois.';
  if (res.purgedCount === 0) return { info: null, error: `Nenhum item foi removido. ${kept} Motivo: ${reasons}` };
  return {
    info: removed,
    error: `${plural(res.failedCount, 'item não foi removido', 'itens não foram removidos')}. ${kept} Motivo: ${reasons}`
  };
}
