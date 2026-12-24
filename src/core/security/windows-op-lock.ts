/**
 * Trava única de operações do Windows (DISM, SFC, CHKDSK, PnPUtil e instaladores WinGet/GPU/Drivers).
 * Impede que duas operações conflitantes do sistema rodem ao mesmo tempo e informa
 * explicitamente qual operação já está em andamento.
 */

export interface WindowsOpLockHandle {
  release: () => void;
}

export class WindowsOperationLock {
  private active: { ownerId: string; label: string; startedAt: number } | null = null;

  getActive(): { ownerId: string; label: string; startedAt: number } | null {
    return this.active ? { ...this.active } : null;
  }

  acquire(ownerId: string, label: string): WindowsOpLockHandle {
    if (this.active) {
      throw new Error(
        `WINDOWS_OP_LOCKED: Já existe uma operação do Windows em andamento (${this.active.label}). Aguarde a conclusão antes de iniciar "${label}".`
      );
    }
    this.active = { ownerId, label, startedAt: Date.now() };
    let released = false;
    return {
      release: () => {
        if (released) return;
        released = true;
        if (this.active?.ownerId === ownerId) {
          this.active = null;
        }
      }
    };
  }

  async withLock<T>(ownerId: string, label: string, fn: () => Promise<T>): Promise<T> {
    const handle = this.acquire(ownerId, label);
    try {
      return await fn();
    } finally {
      handle.release();
    }
  }
}

/** Instância padrão compartilhada no processo principal. */
export const globalWindowsOpLock = new WindowsOperationLock();
