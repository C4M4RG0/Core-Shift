export type ThemeMode = 'dark' | 'light' | 'system';

export interface AppSettings {
  schemaVersion: 1;
  language: 'pt-BR';
  theme: ThemeMode;
  accent: string;
  monitorIntervalMs: number;
  historyPoints: number;
  sidebarCollapsed: boolean;
  closeToTray: boolean;
  startMinimized: boolean;
  reducedMotion: boolean;
  backgroundAlertsEnabled: boolean;
}

export interface AppInfo {
  name: string;
  version: string;
  electron: string;
  chrome: string;
  node: string;
  isPackaged: boolean;
  databaseAvailable: boolean;
  databaseError: string | null;
  userDataPath: string;
  autostart: boolean;
  applyEnabled: boolean;
}

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export interface LogEntry {
  id: number;
  ts: number;
  level: LogLevel;
  scope: string;
  message: string;
  data: string | null;
}

export interface OperationRecord {
  id: string;
  ts: number;
  kind: 'simulation' | 'detection' | 'apply' | 'revert';
  optimizationIds: string[];
  summary: string;
}

/** Envelope padrão de respostas IPC. */
export type IpcResult<T> = { ok: true; data: T } | { ok: false; error: { code: string; message: string } };

export interface ProcessResourceUsage {
  pid: number;
  type: string;
  cpuPct: number;
  workingSetKB: number;
}
