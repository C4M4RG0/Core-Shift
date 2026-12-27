import type { BrowserWindow } from 'electron';
import { CloseConfirmationCoordinator } from './close-guard';
import type { CreateMainWindowOptions } from './main-window';

export interface ExitFlowDeps {
  shouldCloseToTray: () => boolean;
  getActiveOperations: () => readonly string[];
}

/**
 * Fluxo único de saída do aplicativo (X da janela, "Sair" da bandeja e `before-quit`).
 * Toda janela principal deve usar `windowOptions()`, para que os caminhos de saída
 * compartilhem a mesma confirmação e perguntem uma única vez por tentativa.
 */
export class ExitFlow {
  private quitting = false;
  private readonly coordinator = new CloseConfirmationCoordinator();

  constructor(private readonly deps: ExitFlowDeps) {}

  isQuitting(): boolean {
    return this.quitting;
  }

  windowOptions(): Pick<
    CreateMainWindowOptions,
    'shouldCloseToTray' | 'isQuitting' | 'confirmClose' | 'onCloseCancelled'
  > {
    return {
      shouldCloseToTray: this.deps.shouldCloseToTray,
      isQuitting: () => this.quitting,
      confirmClose: (win) => this.coordinator.confirmExitAttempt(win, this.deps.getActiveOperations),
      onCloseCancelled: () => this.abandonExit()
    };
  }

  /** Saída explícita (bandeja). Retorna `true` se o aplicativo pode encerrar. */
  confirmQuit(win: BrowserWindow | null): boolean {
    this.quitting = this.coordinator.confirmExitAttempt(win, this.deps.getActiveOperations);
    return this.quitting;
  }

  handleBeforeQuit(event: { preventDefault: () => void }, win: BrowserWindow | null): void {
    if (!this.confirmQuit(win)) event.preventDefault();
  }

  /** Descarta uma saída cancelada ou que não se completou (ex.: janela reaberta). */
  abandonExit(): void {
    this.quitting = false;
    this.coordinator.reset();
  }
}
