/**
 * Detecção centralizada de erros de falta de elevação (Administrador / UAC).
 *
 * Regras:
 * - Código de saída 740 (ERROR_ELEVATION_REQUIRED) é a prova principal.
 * - Código de saída 0 NUNCA é tratado como falta de elevação por causa do texto
 *   (evita falso positivo em builds do Windows terminados em `.740`, ex.: `10.0.26300.740`).
 * - Para outros códigos diferentes de 0, aceita apenas padrões explícitos de erro
 *   (`Error: 740`, `Erro: 740`, `0x2e4`, `0x800702e4` ou mensagens oficiais de elevação),
 *   nunca dígitos soltos dentro de números de versão.
 */

const EXPLICIT_ERROR_740_RX = /(?:^|[\s([,;])(?:erro|error|c[oó]digo|code)\s*[:=\-]?\s*740\b/i;
const HEX_ELEVATION_RX = /\b0x(?:8007)?0?2e4\b/i;
const ELEVATION_PHRASE_RX =
  /\b(?:requested operation requires elevation|elevated permissions are required|requires elevation)\b|\ba\s+opera[cç][aã]o\s+solicitada\s+requer\s+eleva[cç][aã]o\b|\bprivil[eé]gios\s+elevados\s+(?:s[aã]o\s+)?necess[aá]rios\b/i;

const EXPLICIT_ERROR_1223_RX = /(?:^|[\s([,;])(?:erro|error|c[oó]digo|code)\s*[:=\-]?\s*1223\b/i;
const HEX_CANCELLED_RX = /\b0x(?:8007)?0?4c7\b/i;
const UAC_DENIED_PHRASE_RX =
  /\b(?:cancelad[oa]?|canceled|cancelled|access is denied|acesso negado|uac|eleva(?:tion|ç[aã]o))\b/i;

export function isElevationRequiredError(
  exitCode: number | null | undefined,
  output?: string | null
): boolean {
  if (exitCode === 740) return true;
  if (exitCode === 0) return false;

  const text = (output ?? '').trim();
  if (!text) return false;

  return (
    EXPLICIT_ERROR_740_RX.test(text) ||
    HEX_ELEVATION_RX.test(text) ||
    ELEVATION_PHRASE_RX.test(text)
  );
}

/**
 * Detecção de cancelamento de UAC (1223 / ERROR_CANCELLED) ou falta de elevação
 * em instaladores/atualizadores (como WinGet), sem falso positivo em números de versão.
 */
export function isUacDeniedOrCanceledError(
  exitCode: number | null | undefined,
  output?: string | null
): boolean {
  if (exitCode === 0) return false;
  if (exitCode === 1223) return true;
  if (isElevationRequiredError(exitCode, output)) return true;

  const text = (output ?? '').trim();
  if (!text) return false;

  return (
    EXPLICIT_ERROR_1223_RX.test(text) ||
    HEX_CANCELLED_RX.test(text) ||
    UAC_DENIED_PHRASE_RX.test(text)
  );
}

export const INSTALLER_NEEDS_ADMIN_MESSAGE =
  'O instalador exige administrador e o Windows não permitiu abri-lo. Nada foi instalado. Abra o CoreShift como administrador e tente de novo.';

/**
 * Abre um instalador e traduz a recusa por falta de elevação. O `spawn` não mostra o UAC: o Windows
 * recusa com 740, que o Node entrega como `EACCES`/`EPERM`. Envolve só a abertura, para que
 * erros de permissão ao baixar ou gravar arquivos não sejam confundidos com falta de administrador.
 */
export async function runInstallerExplainingElevation(
  run: () => Promise<{ exitCode: number }>
): Promise<{ exitCode: number }> {
  let res: { exitCode: number };
  try {
    res = await run();
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === 'EACCES' || code === 'EPERM') throw new Error(INSTALLER_NEEDS_ADMIN_MESSAGE);
    // A mensagem do Node traz o caminho completo da pasta temporária do usuário
    if (code) throw new Error(`Não foi possível abrir o instalador (${code}). Nada foi instalado.`);
    throw err;
  }
  if (res.exitCode === 740) throw new Error(INSTALLER_NEEDS_ADMIN_MESSAGE);
  return res;
}
