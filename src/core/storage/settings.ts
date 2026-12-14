import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { DEFAULT_SETTINGS, migrateAccentColor } from '@shared/constants/app';
import { settingsFileSchema, settingsPatchSchema } from '@shared/schemas/ipc';
import type { AppSettings } from '@shared/types/app';

export class SettingsStore {
  private current: AppSettings;

  constructor(private readonly filePath: string) {
    this.current = this.load();
  }

  private load(): AppSettings {
    if (!existsSync(this.filePath)) {
      return { ...DEFAULT_SETTINGS };
    }
    try {
      const raw = JSON.parse(readFileSync(this.filePath, 'utf8'));
      const rawObj = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
      const originalAccent = rawObj.accent;
      const migratedAccent = migrateAccentColor(originalAccent);
      const merged = { ...DEFAULT_SETTINGS, ...rawObj, accent: migratedAccent };
      const parsed = settingsFileSchema.safeParse(merged);
      if (parsed.success) {
        if (typeof originalAccent === 'string' && originalAccent !== migratedAccent) {
          try {
            this.save(parsed.data);
          } catch {
            // ignora erro de persistência durante migração em modo somente leitura
          }
        }
        return parsed.data;
      }
      return { ...DEFAULT_SETTINGS };
    } catch {
      return { ...DEFAULT_SETTINGS };
    }
  }

  get(): AppSettings {
    return { ...this.current };
  }

  update(patch: unknown): AppSettings {
    const valid = settingsPatchSchema.parse(patch);
    const next: AppSettings = {
      ...this.current,
      ...valid,
      ...(valid.accent !== undefined ? { accent: migrateAccentColor(valid.accent) } : {})
    };
    this.save(next);
    this.current = next;
    return this.get();
  }

  private save(settings: AppSettings): void {
    mkdirSync(dirname(this.filePath), { recursive: true });
    const tmp = `${this.filePath}.tmp`;
    writeFileSync(tmp, JSON.stringify(settings, null, 2), 'utf8');
    renameSync(tmp, this.filePath);
  }
}
