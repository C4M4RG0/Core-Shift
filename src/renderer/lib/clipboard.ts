/**
 * Helper unificado de cópia de texto para a área de transferência.
 *
 * Usa o canal IPC somente-escrita `clipboard:write-text` (`window.coreshift.app.copyText`),
 * que funciona mesmo com a política restritiva do Electron (`hardenSession`) negando
 * todas as permissões do Chromium (`NotAllowedError` em `navigator.clipboard`).
 * Nunca lê a área de transferência nem relaxa permissões da sessão.
 */
export async function copyTextToClipboard(
  text: string
): Promise<{ ok: boolean; error?: string }> {
  if (!text) {
    return { ok: false, error: 'Nenhum texto para copiar.' };
  }

  try {
    if (typeof window !== 'undefined' && window.coreshift?.app?.copyText) {
      const res = await window.coreshift.app.copyText(text);
      if (res?.copied) return { ok: true };
      return { ok: false, error: 'Não foi possível gravar na área de transferência.' };
    }
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Falha ao copiar para a área de transferência.'
    };
  }

  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return { ok: true };
    }
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Área de transferência indisponível.'
    };
  }

  return { ok: false, error: 'Área de transferência indisponível neste ambiente.' };
}
