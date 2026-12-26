import { dialog, type BrowserWindow, type MessageBoxSyncOptions } from 'electron';

export type ShowMessageBoxSyncFn = (options: MessageBoxSyncOptions) => number;

/**
 * Avisa o usuário antes de fechar ou encerrar o CoreShift quando há uma ou mais
 * operações em andamento (Manutenção, Drivers, GPU, Essenciais, Atualizações,
 * Debloat/Restauração, Limpeza profunda/Quarentena ou Duplicados).
 *
 * Informa de forma honesta qual operação está ativa, que fechar agora pode
 * interrompê-la ou deixá-la incompleta sem registrar o resultado final, e recomenda
 * aguardar — nunca promete que ela continuará em segundo plano.
 *
 * @returns `true` se o fechamento pode prosseguir; `false` se o usuário optou por continuar aberto.
 */
export function confirmCloseDuringActiveOperations(
  win: BrowserWindow | null,
  getActiveOperations: () => readonly string[],
  showMessageBoxSyncFn?: ShowMessageBoxSyncFn
): boolean {
  const active = getActiveOperations().filter((s) => Boolean(s && s.trim()));
  if (active.length === 0) return true;

  const listText = active.join(', ');
  const options: MessageBoxSyncOptions = {
    type: 'warning',
    title: 'Operação em andamento',
    message:
      active.length === 1
        ? `Há uma operação em andamento: ${listText}.`
        : `Há ${active.length} operações em andamento: ${listText}.`,
    detail:
      'Fechar o CoreShift agora pode interromper o processo ou deixá-lo continuar em segundo plano no Windows, e o resultado final não será registrado no histórico. O recomendado é aguardar a conclusão. Deseja fechar o aplicativo mesmo assim?',
    buttons: ['Continuar aberto', 'Fechar mesmo assim'],
    defaultId: 0,
    cancelId: 0,
    noLink: true
  };

  const response = showMessageBoxSyncFn
    ? showMessageBoxSyncFn(options)
    : win
      ? dialog.showMessageBoxSync(win, options)
      : dialog.showMessageBoxSync(options);

  return response === 1;
}

/**
 * Compatibilidade direta para checagem de manutenção em andamento.
 */
export function confirmCloseDuringMaintenance(
  win: BrowserWindow | null,
  isMaintenanceRunning: () => boolean,
  showMessageBoxSyncFn?: ShowMessageBoxSyncFn
): boolean {
  return confirmCloseDuringActiveOperations(
    win,
    () => (isMaintenanceRunning() ? ['Manutenção do sistema'] : []),
    showMessageBoxSyncFn
  );
}

/**
 * Coordenador único de confirmação de saída por tentativa de fechamento.
 * Garante que o aviso de operações ativas seja exibido EXATAMENTE UMA VEZ
 * por tentativa (ao fechar pelo X, sair pela bandeja ou desligar o Windows),
 * sem repetir a pergunta entre `win.on('close')` e `app.on('before-quit')`.
 * Se o usuário cancelar, a próxima tentativa volta a perguntar.
 */
export class CloseConfirmationCoordinator {
  private confirmedForCurrentAttempt = false;

  isConfirmed(): boolean {
    return this.confirmedForCurrentAttempt;
  }

  reset(): void {
    this.confirmedForCurrentAttempt = false;
  }

  confirmExitAttempt(
    win: BrowserWindow | null,
    getActiveOperations: () => readonly string[],
    showMessageBoxSyncFn?: ShowMessageBoxSyncFn
  ): boolean {
    if (this.confirmedForCurrentAttempt) {
      return true;
    }
    const ok = confirmCloseDuringActiveOperations(win, getActiveOperations, showMessageBoxSyncFn);
    if (ok) {
      this.confirmedForCurrentAttempt = true;
    } else {
      this.confirmedForCurrentAttempt = false;
    }
    return ok;
  }
}
