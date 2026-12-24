import { dialog, type BrowserWindow, type MessageBoxSyncOptions } from 'electron';

export type ShowMessageBoxSyncFn = (options: MessageBoxSyncOptions) => number;

/**
 * Avisa o usuário antes de fechar o CoreShift quando há uma fila de manutenção
 * do sistema em andamento. Nunca afirma que fechar o aplicativo cancela ou desfaz
 * o reparo do Windows — explica explicitamente que a operação pode continuar em
 * segundo plano no sistema.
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
      'Fechar o CoreShift não interrompe nem desfaz reparos já iniciados pelo Windows (como DISM, SFC ou CHKDSK) — a operação pode continuar em segundo plano no sistema. Deseja fechar o aplicativo mesmo assim?',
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
