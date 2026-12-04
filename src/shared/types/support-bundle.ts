/**
 * Tipos do Pacote de Suporte com prévia e ocultação de dados sensíveis.
 * Gerado exclusivamente de forma local; o envio cabe ao usuário.
 */

export interface SupportBundleOptions {
  days: number;
  includeAppInfo: boolean;
  includeSystemInfo: boolean;
  includeRecentErrors: boolean;
  includeReliabilityEvents: boolean;
  includeInventoryDiff: boolean;
  /** Ativado por padrão: oculta usuário, dispositivo, rede, caminhos pessoais, args e segredos. */
  redactSensitiveData: boolean;
}

export interface SupportBundleFile {
  name: 'report.md' | 'bundle.json' | 'logs.txt';
  kind: 'markdown' | 'json' | 'log';
  content: string;
  bytes: number;
}

export interface SupportBundlePreview {
  generatedAt: number;
  options: SupportBundleOptions;
  redactionStats: {
    enabled: boolean;
    totalRedactions: number;
    categoriesApplied: string[];
  };
  files: SupportBundleFile[];
}

export interface SupportBundleExportResult {
  saved: boolean;
  directory: string | null;
  filesWritten: string[];
}
