/**
 * Lock compartilhado de concorrência para filas do WinGet
 * (compartilhado entre Instalar essenciais e Atualizar aplicativos).
 */
export class WinGetQueueLock {
  private owner: string | null = null;

  isBusy(): boolean {
    return this.owner !== null;
  }

  currentOwner(): string | null {
    return this.owner;
  }

  acquire(owner: string): boolean {
    if (this.owner !== null) return false;
    this.owner = owner;
    return true;
  }

  release(owner: string): void {
    if (this.owner === owner) {
      this.owner = null;
    }
  }
}
