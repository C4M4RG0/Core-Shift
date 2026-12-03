import { appendFileSync, mkdirSync, statSync, renameSync, existsSync } from 'node:fs';
import { dirname } from 'node:path';
import type { LogLevel } from '@shared/types/app';
import type { CoreDatabase } from './database';

const MAX_LOG_BYTES = 2 * 1024 * 1024;

export class AppLogger {
  constructor(
    private readonly db: CoreDatabase | null,
    private readonly logFilePath: string | null
  ) {
    if (this.logFilePath) {
      try {
        mkdirSync(dirname(this.logFilePath), { recursive: true });
      } catch {
        // ignore
      }
    }
  }

  debug(scope: string, message: string, data?: unknown): void {
    this.write('debug', scope, message, data);
  }

  info(scope: string, message: string, data?: unknown): void {
    this.write('info', scope, message, data);
  }

  warn(scope: string, message: string, data?: unknown): void {
    this.write('warn', scope, message, data);
  }

  error(scope: string, message: string, data?: unknown): void {
    this.write('error', scope, message, data);
  }

  private write(level: LogLevel, scope: string, message: string, data?: unknown): void {
    this.db?.insertLog(level, scope, message, data);

    if (this.logFilePath) {
      try {
        if (existsSync(this.logFilePath) && statSync(this.logFilePath).size > MAX_LOG_BYTES) {
          renameSync(this.logFilePath, `${this.logFilePath}.1`);
        }
        const line = `${new Date().toISOString()} [${level.toUpperCase()}] [${scope}] ${message}${
          data !== undefined ? ' ' + JSON.stringify(data) : ''
        }\n`;
        appendFileSync(this.logFilePath, line, 'utf8');
      } catch {
        // ignore
      }
    }
  }
}
