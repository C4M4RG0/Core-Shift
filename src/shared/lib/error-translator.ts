/**
 * Tradução única de códigos de erro do CoreShift para português claro,
 * informando sempre causa + próximo passo, sem expor caminhos pessoais.
 */

export interface TranslatedError {
  code: string;
  cause: string;
  nextStep: string;
  message: string;
}

const PERSONAL_PATH_RX =
  /[A-Za-z]:(?:\\\\|\\)Users(?:\\\\|\\)[^\\/\r\n"'`]+(?:(?:\\\\|\\)[^\r\n"'`]*)?|\/(?:Users|home)\/[^/\r\n"'`]+(?:\/[^\r\n"'`]*)?/gi;

export function redactPersonalPathsFromError(raw: string): string {
  return raw.replace(PERSONAL_PATH_RX, '[CAMINHO-PESSOAL]');
}

export function translateAppError(err: unknown, contextLabel?: string): TranslatedError {
  const rawMessage = err instanceof Error ? err.message : typeof err === 'string' ? err : String(err ?? '');
  const safeRaw = redactPersonalPathsFromError(rawMessage).trim();
  const upper = safeRaw.toUpperCase();
  const prefix = contextLabel ? `${contextLabel}: ` : '';

  // Mensagens próprias já dizem a causa; vêm antes para o texto interno não casar com outra regra
  const own = /\b(WINDOWS_OP_LOCKED|SERVICE_PROTECTION_UNVERIFIED|ORIGINAL_NOT_SAVED|GAME_PROFILE_FAILED):\s*([\s\S]+)/.exec(safeRaw);
  if (own) {
    const code = own[1]!;
    const cause = own[2]!.trim();
    // Aqui a própria mensagem já diz o que foi mantido, reposto ou não pôde ser reposto
    const nextStep = code === 'GAME_PROFILE_FAILED' ? 'Tente novamente.' : 'Nada foi alterado.';
    return { code, cause, nextStep, message: `${prefix}${cause} ${nextStep}` };
  }

  if (
    upper.includes('TIMEOUT') ||
    upper.includes('TIMED OUT') ||
    upper.includes('TEMPO LIMITE') ||
    upper.includes('TEMPO ESGOTADO')
  ) {
    const cause = 'A operação excedeu o tempo limite de resposta.';
    const nextStep = 'Aguarde o sistema estabilizar e tente novamente.';
    return { code: 'TIMEOUT', cause, nextStep, message: `${prefix}${cause} ${nextStep}` };
  }

  if (
    upper.includes('STORAGE_UNAVAILABLE') ||
    upper.includes('BANCO SQLITE INDISPONÍVEL') ||
    upper.includes('BANCO DE DADOS INDISPONÍVEL')
  ) {
    const cause = 'O banco de dados local está indisponível.';
    const nextStep = 'Reinicie o CoreShift e verifique espaço em disco e permissões da pasta de dados.';
    return { code: 'STORAGE_UNAVAILABLE', cause, nextStep, message: `${prefix}${cause} ${nextStep}` };
  }

  if (
    upper.includes('ELEVATION_REQUIRED') ||
    upper.includes('ACCESS_DENIED') ||
    upper.includes('EACCES') ||
    upper.includes('ACESSO NEGADO') ||
    upper.includes('PRIVILÉGIOS DE ADMINISTRADOR') ||
    upper.includes('PRIVILÉGIOS ADMINISTRATIVOS') ||
    /\b(?:CÓDIGO|CODE)\s*(?:5|740)\b/i.test(safeRaw)
  ) {
    const cause = 'Permissão insuficiente para esta operação.';
    const nextStep = 'Execute o CoreShift como Administrador e tente novamente.';
    return { code: 'ACCESS_DENIED', cause, nextStep, message: `${prefix}${cause} ${nextStep}` };
  }

  if (upper.includes('PID_REUSED')) {
    const cause = 'O processo selecionado mudou ou foi substituído por outro (reuso de PID).';
    const nextStep = 'Atualize a lista de processos antes de tentar novamente.';
    return { code: 'PID_REUSED', cause, nextStep, message: `${prefix}${cause} ${nextStep}` };
  }

  if (
    upper.includes('SERVICE_PROTECTED') ||
    upper.includes('PROCESS_PROTECTED') ||
    upper.includes('STARTUP_PROTECTED')
  ) {
    const cause = 'Este item é protegido por ser essencial ao sistema ou à segurança.';
    const nextStep = 'Nenhuma alteração foi aplicada para preservar a estabilidade do Windows.';
    return { code: 'PROTECTED', cause, nextStep, message: `${prefix}${cause} ${nextStep}` };
  }

  if (
    upper.includes('ECONNRESET') ||
    upper.includes('ENOTFOUND') ||
    upper.includes('ETIMEDOUT') ||
    upper.includes('NETWORK') ||
    upper.includes('CONEXÃO')
  ) {
    const cause = 'Falha de comunicação de rede durante a operação.';
    const nextStep = 'Verifique sua conexão com a internet e tente novamente.';
    return { code: 'NETWORK_ERROR', cause, nextStep, message: `${prefix}${cause} ${nextStep}` };
  }

  if (upper.includes('EBUSY') || upper.includes('EPERM') || upper.includes('EM USO')) {
    const cause = 'O arquivo ou recurso está bloqueado por outro programa.';
    const nextStep = 'Feche aplicativos que possam estar usando o item e tente novamente.';
    return { code: 'RESOURCE_BUSY', cause, nextStep, message: `${prefix}${cause} ${nextStep}` };
  }

  if (upper.includes('CANCEL') || upper.includes('ABORT')) {
    const cause = 'A operação foi cancelada antes de concluir.';
    const nextStep = 'Você pode iniciá-la novamente quando desejar.';
    return { code: 'CANCELLED', cause, nextStep, message: `${prefix}${cause} ${nextStep}` };
  }

  const cause = safeRaw
    ? safeRaw.replace(/^[A-Z0-9_]+:\s*/, '').slice(0, 220)
    : 'Ocorreu uma falha inesperada durante a operação.';
  const nextStep = 'Tente novamente ou consulte o Histórico e os logs locais para detalhes.';
  return {
    code: 'UNKNOWN',
    cause,
    nextStep,
    message: `${prefix}${cause}${cause.endsWith('.') ? '' : '.'} ${nextStep}`
  };
}
