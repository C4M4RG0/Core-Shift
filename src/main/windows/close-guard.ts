import { dialog, type BrowserWindow, type MessageBoxSyncOptions } from 'electron';

export type ShowMessageBoxSyncFn = (options: MessageBoxSyncOptions) => number;

/**
 * Avisa o usuário antes de fechar o CoreShift quando há uma fila de manutenção
 * do sistema em andamento. Informa de forma honesta que o reparo pode ser
 * interrompido ou continuar em segundo plano no Windows, que o resultado não
 * será registrado e que o recomendado é aguardar a conclusão.
 *
 * @returns `true` se o fechamento pode prosseguir; `false` se o usuário optou por manter aberto.
 */
export function confirmCloseDuringMaintenance(
  win: BrowserWindow | null,
  isMaintenanceRunning: () => boolean,
  showMessageBoxSyncFn?: ShowMessageBoxSyncFn
): boolean {
  if (!isMaintenanceRunning()) return true;

  const options: MessageBoxSyncOptions = {
    type: 'warning',
    title: 'Manutenção do sistema em andamento',
    message: 'Há uma operação de manutenção do Windows em andamento.',
    detail:
      'Fechar o CoreShift agora pode interromper o reparo ou deixá-lo continuar em segundo plano no Windows, e o resultado final não será registrado no histórico. O recomendado é aguardar a conclusão. Deseja fechar o aplicativo mesmo assim?',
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
