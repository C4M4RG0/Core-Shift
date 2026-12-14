import { formatCountSummaryPt } from '@shared/lib/plural-pt';
import type { SnapshotComparisonReport } from '@shared/types/backup';
import type { RegistryData, RegistryValueType } from '@shared/types/optimization';

/**
 * Formata o caminho completo de uma entrada do Registro para exibição humana.
 * Valor padrão (nome vazio `""`) é exibido como `(Padrão)` em vez de terminar em `\`.
 */
export function formatRegistryKeyPath(hive: string, key: string, valueName: string): string {
  const cleanKey = key.replace(/\\+$/, '');
  const label = valueName === '' ? '(Padrão)' : valueName;
  return `${hive}\\${cleanKey}\\${label}`;
}

/**
 * Formata um valor do Registro para leitura humana:
 * - Inexistente -> "Não existe"
 * - String vazia -> "(vazio)"
 * - REG_DWORD -> decimal e hexadecimal, ex.: "0 (0x0)", "255 (0xff)"
 * - Outros textos -> texto original
 */
export function formatRegistryValue(
  exists: boolean,
  value: RegistryData | null | undefined,
  valueType?: RegistryValueType | null
): string {
  if (!exists || value === null || value === undefined) {
    return 'Não existe';
  }
  if (valueType === 'REG_DWORD' || typeof value === 'number') {
    const n = typeof value === 'number' ? value : Number(value);
    if (Number.isFinite(n) && Number.isInteger(n) && n >= 0) {
      return `${n} (0x${n.toString(16)})`;
    }
  }
  const str = String(value);
  if (str === '') return '(vazio)';
  return str;
}

/**
 * Corta valores textuais longos preservando o conteúdo integral para `title` e ação "Copiar".
 */
export function truncateRegistryText(
  text: string,
  maxLength = 64
): { display: string; truncated: boolean; full: string } {
  if (text.length <= maxLength) {
    return { display: text, truncated: false, full: text };
  }
  return {
    display: `${text.slice(0, Math.max(1, maxLength - 1))}…`,
    truncated: true,
    full: text
  };
}

/**
 * Monta o resumo textual da comparação usando pluralização pt-BR sem contagens zeradas.
 */
export function formatComparisonSummaryPt(counts: SnapshotComparisonReport['counts']): string {
  const text = formatCountSummaryPt(
    [
      { count: counts.matchesApplied, singular: 'igual ao aplicado', plural: 'iguais ao aplicado' },
      {
        count: counts.revertedMatchesOriginal ?? 0,
        singular: 'revertida no valor original',
        plural: 'revertidas no valor original'
      },
      { count: counts.matchesOriginal, singular: 'igual ao original', plural: 'iguais ao original' },
      {
        count: counts.revertedReapplied ?? 0,
        singular: 'reaplicada depois da reversão',
        plural: 'reaplicadas depois da reversão'
      },
      {
        count: counts.externallyModified,
        singular: 'alterada por outro programa',
        plural: 'alteradas por outro programa'
      },
      { count: counts.readError, singular: 'erro de leitura', plural: 'erros de leitura' }
    ],
    'nenhuma entrada comparada'
  );
  return `${text}.`;
}
