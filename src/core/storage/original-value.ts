import type { CoreDatabase } from './database';

/**
 * Guarda o valor original de algo que o app promete desfazer.
 * Ordem obrigatória: ler o original → salvar → confirmar que foi salvo → alterar.
 *
 * Diferente de `getKvState`/`setKvState`, aqui banco indisponível, linha ilegível ou
 * gravação não confirmada sempre lançam `ORIGINAL_NOT_SAVED`, e nunca parecem "nada salvo".
 */
export function originalNotSaved(reason: string): Error {
  return new Error(`ORIGINAL_NOT_SAVED: ${reason}`);
}

export class OriginalValueStore<T> {
  constructor(
    private readonly db: CoreDatabase | undefined,
    /** O que está sendo guardado, com artigo (ex.: "o plano de energia anterior"). */
    private readonly label: string,
    private readonly isValid: (value: unknown) => value is T
  ) {}

  /** `null` só quando o banco confirmou que não há original salvo. */
  readEntry(key: string): { value: T; savedAt: number } | null {
    let stored: { value: unknown; updatedAt: number } | null;
    try {
      if (!this.db) throw new Error('Banco de dados indisponível.');
      stored = this.db.readKvStateStrict(key);
    } catch {
      throw originalNotSaved(`Não foi possível consultar ${this.label} no armazenamento local do CoreShift.`);
    }
    if (!stored) return null;
    if (!this.isValid(stored.value)) {
      throw originalNotSaved(`O registro que guarda ${this.label} está ilegível.`);
    }
    return { value: stored.value, savedAt: stored.updatedAt };
  }

  read(key: string): T | null {
    return this.readEntry(key)?.value ?? null;
  }

  /** Salva apenas se ainda não houver original. */
  saveIfAbsent(key: string, value: T): { created: boolean; original: T } {
    const existing = this.read(key);
    if (existing !== null) return { created: false, original: existing };
    this.replace(key, value);
    return { created: true, original: value };
  }

  /** Grava o original e só retorna depois de reler o que foi gravado. */
  replace(key: string, value: T): void {
    let confirmed = false;
    try {
      this.db?.setKvState(key, value);
      confirmed = JSON.stringify(this.read(key)) === JSON.stringify(value);
    } catch {
      confirmed = false;
    }
    if (!confirmed) {
      throw originalNotSaved(`Não foi possível salvar ${this.label} no armazenamento local do CoreShift.`);
    }
  }

  /** Remove o original. Retorna `false` se não conseguiu, para o chamador registrar no log. */
  discard(key: string): boolean {
    try {
      this.db?.deleteKvState(key);
      return true;
    } catch {
      return false;
    }
  }
}
