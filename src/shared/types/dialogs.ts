/**
 * Tipos compartilhados de retorno dos diálogos nativos (processo principal, preload e renderer).
 * Fonte única de verdade para evitar divergências entre IPC main e preload.
 */
export interface SaveFileDialogResult {
  saved: boolean;
  path: string | null;
}

export interface PickStorageRootResult {
  selected: boolean;
  rootPath: string | null;
}

export interface PickDuplicatesFolderResult {
  selected: boolean;
  paths: string[];
}

export interface CheckFoldersResult {
  existing: string[];
  missing: string[];
}
