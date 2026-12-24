/**
 * Registro central de operações ativas no processo principal.
 * Consultado ao fechar a janela (X), ao sair pela bandeja e no desligamento do Windows
 * para avisar o usuário sobre qualquer operação em andamento antes de encerrar.
 */

export type ActiveOperationProvider = () => string | null;

export class ActiveOperationsRegistry {
  private readonly providers = new Map<string, ActiveOperationProvider>();

  registerProvider(id: string, provider: ActiveOperationProvider): () => void {
    this.providers.set(id, provider);
    return () => {
      this.providers.delete(id);
    };
  }

  getActiveOperations(): string[] {
    const active: string[] = [];
    for (const provider of this.providers.values()) {
      try {
        const label = provider();
        if (label && label.trim()) {
          active.push(label.trim());
        }
      } catch {
        // ignora falha de consulta individual
      }
    }
    return active;
  }

  hasActiveOperations(): boolean {
    return this.getActiveOperations().length > 0;
  }
}
