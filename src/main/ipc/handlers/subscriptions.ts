import { IPC_EVENTS } from '@shared/constants/ipc-channels';
import type { SystemContext } from '@shared/types/optimization';
import type { IpcDeps } from './types';

export async function buildSystemContext(deps: IpcDeps): Promise<SystemContext> {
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

export function registerIpcEventSubscriptions(deps: IpcDeps): void {
  const send = (channel: string, payload: unknown) => {
    const win = deps.getMainWindow();
    if (win && !win.isDestroyed()) {
      win.webContents.send(channel, payload);
    }
  };

  deps.apps.subscribeDebloatQueue((state) => send(IPC_EVENTS.debloatQueueChanged, state));
  deps.debloatRestore.subscribeQueue((state) => send(IPC_EVENTS.debloatRestoreQueueChanged, state));
  deps.deepClean.subscribeProgress((session) => send(IPC_EVENTS.deepCleanScanProgress, session));
  deps.storageAnalyzer.subscribeProgress((report) => send(IPC_EVENTS.storageAnalysisProgress, report));
  deps.duplicates.subscribeProgress((progress) => send(IPC_EVENTS.duplicatesProgress, progress));
  deps.deepClean.subscribeExecProgress((report) => send(IPC_EVENTS.deepCleanExecProgress, report));
}
