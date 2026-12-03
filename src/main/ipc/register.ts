import { app, ipcMain, shell, type BrowserWindow, type IpcMainInvokeEvent } from 'electron';
import { dirname } from 'node:path';
import type { z } from 'zod';
import { IPC_EVENTS, IPC_INVOKE } from '@shared/constants/ipc-channels';
import {
  autostartArgsSchema,
  detectArgsSchema,
  emptyArgsSchema,
  logsListArgsSchema,
  openExternalArgsSchema,
  operationsListArgsSchema,
  settingsPatchSchema,
  simulateArgsSchema
} from '@shared/schemas/ipc';
import type { AppInfo, IpcResult, ProcessResourceUsage } from '@shared/types/app';
import type { SystemContext } from '@shared/types/optimization';
import type { HardwareCollector } from '@core/hardware/collector';
import type { SystemMonitor } from '@core/system-monitor/monitor';
import type { OptimizationEngine } from '@core/optimization-engine/engine';
import type { CoreDatabase } from '@core/storage/database';
import type { SettingsStore } from '@core/storage/settings';
import type { AppLogger } from '@core/storage/logger';
import { isAllowedExternalUrl, validateIpcSender } from '@main/security/policy';

export interface IpcDeps {
  getMainWindow: () => BrowserWindow | null;
  devRendererUrl?: string;
  db: CoreDatabase;
  settings: SettingsStore;
  logger: AppLogger;
  hardware: HardwareCollector;
  monitor: SystemMonitor;
  engine: OptimizationEngine;
  getAutostart: () => boolean;
  setAutostart: (enabled: boolean) => boolean;
  onSettingsChanged: () => void;
  logFilePath: string;
}

function ok<T>(data: T): IpcResult<T> {
  return { ok: true, data };
}

function fail(code: string, message: string): IpcResult<never> {
  return { ok: false, error: { code, message } };
}

export function registerIpcHandlers(deps: IpcDeps): void {
  function handle<TSchema extends z.ZodTypeAny, TRes>(
    channel: string,
    schema: TSchema,
    fn: (args: z.infer<TSchema>, event: IpcMainInvokeEvent) => Promise<TRes> | TRes
  ): void {
    ipcMain.removeHandler(channel);
    ipcMain.handle(channel, async (event, rawArgs): Promise<IpcResult<TRes>> => {
      if (!validateIpcSender(event, deps.getMainWindow, deps.devRendererUrl)) {
        deps.logger.warn('security', `IPC rejeitado por origem não confiável no canal ${channel}`);
        return fail('UNAUTHORIZED_SENDER', 'Origem IPC não autorizada.');
      }

      const parsed = schema.safeParse(rawArgs);
      if (!parsed.success) {
        deps.logger.warn('ipc', `Parâmetros inválidos em ${channel}`, {
          issues: parsed.error.issues.slice(0, 5)
        });
        return fail('INVALID_PARAMS', 'Parâmetros inválidos para a operação solicitada.');
      }

      try {
        const data = await fn(parsed.data, event);
        return ok(data);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        deps.logger.error('ipc', `Erro em ${channel}: ${message}`);
        return fail('INTERNAL_ERROR', message);
      }
    });
  }

  async function buildSystemContext(): Promise<SystemContext> {
    const sys = await deps.hardware.getSystemInfo(false);
    return {
      build: sys.os.build,
      isWindows11: sys.os.isWindows11,
      editionId: sys.os.editionId,
      chassis: sys.board.chassis,
      gpuVendors: sys.gpus.map((g) => g.vendor),
      userIsAdmin: sys.os.userIsAdmin
    };
  }

  handle(IPC_INVOKE.appInfo, emptyArgsSchema, (): AppInfo => ({
    name: app.getName(),
    version: app.getVersion(),
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
    isPackaged: app.isPackaged,
    databaseAvailable: deps.db.isAvailable,
    databaseError: deps.db.error,
    userDataPath: app.getPath('userData'),
    autostart: deps.getAutostart(),
    applyEnabled: false
  }));

  handle(IPC_INVOKE.appResourceUsage, emptyArgsSchema, (): ProcessResourceUsage[] =>
    app.getAppMetrics().map((m) => ({
      pid: m.pid,
      type: m.type,
      cpuPct: Math.round(m.cpu.percentCPUUsage * 10) / 10,
      workingSetKB: Math.round(m.memory.workingSetSize)
    }))
  );

  handle(IPC_INVOKE.appSetAutostart, autostartArgsSchema, ({ enabled }) => {
    const applied = deps.setAutostart(enabled);
    deps.logger.info('app', `Inicialização com o Windows alterada para ${applied ? 'ativa' : 'inativa'}`);
    return { autostart: applied };
  });

  handle(IPC_INVOKE.appOpenExternal, openExternalArgsSchema, async ({ url }) => {
    if (!isAllowedExternalUrl(url)) {
      throw new Error('Domínio não permitido para abertura externa.');
    }
    await shell.openExternal(url);
    return { opened: true };
  });

  handle(IPC_INVOKE.appOpenLogsFolder, emptyArgsSchema, async () => {
    await shell.openPath(dirname(deps.logFilePath));
    return { opened: true };
  });

  handle(IPC_INVOKE.systemInfo, emptyArgsSchema, () => deps.hardware.getSystemInfo(false));
  handle(IPC_INVOKE.systemRefresh, emptyArgsSchema, () => deps.hardware.getSystemInfo(true));
  handle(IPC_INVOKE.monitorHistory, emptyArgsSchema, () => deps.monitor.getHistory());
  handle(IPC_INVOKE.memoryDetails, emptyArgsSchema, () => deps.hardware.getMemoryDetails());
  handle(IPC_INVOKE.cpuDetails, emptyArgsSchema, () => deps.hardware.getCpuDetails());

  handle(IPC_INVOKE.settingsGet, emptyArgsSchema, () => deps.settings.get());
  handle(IPC_INVOKE.settingsUpdate, settingsPatchSchema, (patch) => {
    const updated = deps.settings.update(patch);
    deps.monitor.configure({
      intervalMs: updated.monitorIntervalMs,
      maxHistory: updated.historyPoints
    });
    deps.onSettingsChanged();
    const win = deps.getMainWindow();
    if (win && !win.isDestroyed()) {
      win.webContents.send(IPC_EVENTS.settingsChanged, updated);
    }
    deps.logger.info('settings', 'Preferências atualizadas', patch);
    return updated;
  });

  handle(IPC_INVOKE.optimizationsList, emptyArgsSchema, () => deps.engine.list());

  handle(IPC_INVOKE.optimizationsDetect, detectArgsSchema, async (args) => {
    const ctx = await buildSystemContext();
    const results = await deps.engine.detectMany(args?.ids, ctx);
    deps.db.recordOperation({
      id: `det-${Date.now()}`,
      ts: Date.now(),
      kind: 'detection',
      optimizationIds: results.map((r) => r.id),
      summary: `Detecção concluída (${results.length} itens avaliados)`
    });
    return results;
  });

  handle(IPC_INVOKE.optimizationsSimulate, simulateArgsSchema, async ({ ids }) => {
    const ctx = await buildSystemContext();
    const plan = await deps.engine.simulate(ids, ctx);
    deps.db.recordOperation({
      id: plan.id,
      ts: plan.createdAt,
      kind: 'simulation',
      optimizationIds: ids,
      summary: `Simulação: ${plan.summary.willApply} aplicáveis, ${plan.summary.skipped} ignoradas`
    });
    deps.logger.info('optimization', `Simulação gerada (${plan.id})`, plan.summary);
    return plan;
  });

  handle(IPC_INVOKE.optimizationsApply, simulateArgsSchema, async () => {
    await deps.engine.apply();
    return null;
  });

  handle(IPC_INVOKE.logsList, logsListArgsSchema, (args) =>
    deps.db.listLogs(args?.limit ?? 200, args?.level)
  );

  handle(IPC_INVOKE.operationsList, operationsListArgsSchema, (args) =>
    deps.db.listOperations(args?.limit ?? 100)
  );
}
