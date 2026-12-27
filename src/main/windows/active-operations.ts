/**
 * Registro central de operações ativas no processo principal.
 * Consultado ao fechar a janela (X), ao sair pela bandeja e no desligamento do Windows
 * para avisar o usuário sobre qualquer operação em andamento antes de encerrar.
 */

import type { WindowsOperationLock } from '@core/security/windows-op-lock';

export type ActiveOperationProvider = () => string | null;

export class ActiveOperationsRegistry {
  private readonly providers = new Map<string, ActiveOperationProvider>();
  private readonly tracked = new Map<symbol, string>();

  registerProvider(id: string, provider: ActiveOperationProvider): () => void {
    this.providers.set(id, provider);
    return () => {
      this.providers.delete(id);
    };
  }

  /** Mantém `label` ativo enquanto `fn` roda; sai do registro em sucesso, falha ou exceção. */
  async track<T>(label: string, fn: () => Promise<T>): Promise<T> {
    const id = Symbol(label);
    this.tracked.set(id, label);
    try {
      return await fn();
    } finally {
      this.tracked.delete(id);
    }
  }

  getActiveOperations(): string[] {
    const active: string[] = [...this.tracked.values()];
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
    return [...new Set(active)];
  }

  hasActiveOperations(): boolean {
    return this.getActiveOperations().length > 0;
  }
}

/** Donos da trava que não têm fila própria registrada; as filas já informam o próprio estado. */
const STANDALONE_LOCK_OWNERS = ['tools:', 'debloat-single:', 'deep-clean-dism'];

export function describeStandaloneWindowsOp(lock: WindowsOperationLock): string | null {
  const active = lock.getActive();
  return active && STANDALONE_LOCK_OWNERS.some((owner) => active.ownerId.startsWith(owner)) ? active.label : null;
}
