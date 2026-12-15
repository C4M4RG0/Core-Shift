/**
 * Normaliza caminho de pasta no padrão Windows para comparação:
 * - remove espaços nas pontas;
 * - troca `/` por `\`;
 * - remove barras finais extras (preservando raiz de unidade como `C:\`);
 * - converte para minúsculas (Windows é case-insensitive).
 */
export function normalizeFolderKey(raw: string): string {
  const cleaned = raw.trim().replace(/\//g, '\\');
  if (!cleaned) return '';
  if (/^[A-Za-z]:\\+$/.test(cleaned)) {
    return `${cleaned[0]!.toLowerCase()}:\\`;
  }
  return cleaned.replace(/\\+$/, '').toLowerCase();
}

/**
 * Normaliza para exibição/armazenamento preservando capitalização original,
 * mas removendo barras finais redundantes (exceto `C:\`).
 */
export function cleanFolderDisplayPath(raw: string): string {
  const cleaned = raw.trim().replace(/\//g, '\\');
  if (!cleaned) return '';
  if (/^[A-Za-z]:\\+$/.test(cleaned)) {
    return `${cleaned[0]!.toUpperCase()}:\\`;
  }
  return cleaned.replace(/\\+$/, '');
}

/**
 * Retorna true se `child` estiver estritamente contido dentro de `parent`.
 */
export function isSubfolderOf(child: string, parent: string): boolean {
  const c = normalizeFolderKey(child);
  const p = normalizeFolderKey(parent);
  if (!c || !p || c === p) return false;
  const prefix = p.endsWith('\\') ? p : `${p}\\`;
  return c.startsWith(prefix);
}

export interface MergeRootsResult {
  roots: string[];
  added: string[];
  warnings: string[];
}

/**
 * Adiciona novas pastas de origem ignorando repetidas (case-insensitive, sem barra final)
 * e rejeitando pastas aninhadas (quando a nova já está dentro de uma existente ou contém uma existente).
 */
export function mergeDuplicateRoots(
  existing: readonly string[],
  incoming: readonly string[]
): MergeRootsResult {
  const roots = existing.map(cleanFolderDisplayPath).filter(Boolean);
  const added: string[] = [];
  const warnings: string[] = [];

  for (const raw of incoming) {
    const clean = cleanFolderDisplayPath(raw);
    const key = normalizeFolderKey(clean);
    if (!key) continue;

    // 1. Repetida
    const dup = roots.find((r) => normalizeFolderKey(r) === key);
    if (dup) {
      warnings.push(`A pasta "${clean}" já está na lista de origens.`);
      continue;
    }

    // 2. Nova pasta está dentro de uma origem já adicionada
    const parent = roots.find((r) => isSubfolderOf(clean, r));
    if (parent) {
      warnings.push(`"${clean}" já está incluída dentro da pasta de origem "${parent}".`);
      continue;
    }

    // 3. Nova pasta contém uma origem já adicionada
    const child = roots.find((r) => isSubfolderOf(r, clean));
    if (child) {
      warnings.push(
        `"${clean}" já contém a pasta de origem "${child}". Remova a subpasta antes se quiser buscar na pasta inteira.`
      );
      continue;
    }

    roots.push(clean);
    added.push(clean);
  }

  return { roots, added, warnings };
}

/**
 * Adiciona pastas excluídas ignorando repetidas (case-insensitive e sem barra final).
 */
export function mergeDuplicateExcluded(
  existing: readonly string[],
  incoming: readonly string[]
): { excluded: string[]; added: string[]; warnings: string[] } {
  const excluded = existing.map(cleanFolderDisplayPath).filter(Boolean);
  const added: string[] = [];
  const warnings: string[] = [];

  for (const raw of incoming) {
    const clean = cleanFolderDisplayPath(raw);
    const key = normalizeFolderKey(clean);
    if (!key) continue;
    if (excluded.some((e) => normalizeFolderKey(e) === key)) {
      warnings.push(`A pasta "${clean}" já está nas exclusões.`);
      continue;
    }
    excluded.push(clean);
    added.push(clean);
  }

  return { excluded, added, warnings };
}
