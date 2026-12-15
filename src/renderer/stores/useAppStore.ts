import { create } from 'zustand';
import { DEFAULT_SETTINGS } from '@shared/constants/app';
import type { AppInfo, AppSettings } from '@shared/types/app';
import type { DetectionResult, OptimizationDescriptor, SimulationPlan } from '@shared/types/optimization';
import type { MonitorSample, SystemInfo } from '@shared/types/system';
import type { CleanupTabId, RouteId } from '@renderer/lib/navigation';

interface AppStoreState {
  route: RouteId;
  cleanupTab: CleanupTabId;
  appInfo: AppInfo | null;
  settings: AppSettings;
  systemInfo: SystemInfo | null;
  loadingSystem: boolean;
  systemError: string | null;
  samples: MonitorSample[];
  optimizations: OptimizationDescriptor[];
  detections: Record<string, DetectionResult>;
  detecting: boolean;
  simulationPlan: SimulationPlan | null;
  simulating: boolean;
  pendingDuplicatesRoot: string | null;

  setRoute: (route: RouteId) => void;
  setCleanupTab: (tab: CleanupTabId) => void;
  openDuplicatesWithRoot: (root: string) => void;
  consumePendingDuplicatesRoot: () => string | null;
  bootstrap: () => Promise<void>;
  refreshSystemInfo: () => Promise<void>;
  pushSample: (sample: MonitorSample) => void;
  updateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  setAutostart: (enabled: boolean) => Promise<void>;
  detectOptimizations: (ids?: string[]) => Promise<void>;
  simulateOptimizations: (ids: string[]) => Promise<SimulationPlan>;
  clearSimulation: () => void;
}

export const useAppStore = create<AppStoreState>((set, get) => ({
  route: 'overview',
  cleanupTab: 'assisted',
  appInfo: null,
  settings: { ...DEFAULT_SETTINGS },
  systemInfo: null,
  loadingSystem: false,
  systemError: null,
  samples: [],
  optimizations: [],
  detections: {},
  detecting: false,
  simulationPlan: null,
  simulating: false,
  pendingDuplicatesRoot: null,

  setRoute: (route) => {
    if (route === 'duplicates') {
      set({ route: 'cleanup', cleanupTab: 'duplicates' });
      return;
    }
    set({ route });
  },
  setCleanupTab: (cleanupTab) => set({ cleanupTab }),
  openDuplicatesWithRoot: (root) =>
    set({ pendingDuplicatesRoot: root, route: 'cleanup', cleanupTab: 'duplicates' }),
  consumePendingDuplicatesRoot: () => {
    const cur = get().pendingDuplicatesRoot;
    if (cur !== null) set({ pendingDuplicatesRoot: null });
    return cur;
  },

  bootstrap: async () => {
    const api = window.coreshift;
    set({ loadingSystem: true, systemError: null });

    try {
      const [appInfo, settings, history, optimizations] = await Promise.all([
        api.app.info(),
        api.settings.get(),
        api.monitor.history(),
        api.optimizations.list()
      ]);
      set({ appInfo, settings, samples: history, optimizations });
    } catch (err) {
      set({ systemError: err instanceof Error ? err.message : String(err) });
    }

    try {
      const systemInfo = await api.system.info();
      set({ systemInfo, loadingSystem: false });
    } catch (err) {
      set({
        loadingSystem: false,
        systemError: err instanceof Error ? err.message : String(err)
      });
    }
  },

  refreshSystemInfo: async () => {
    set({ loadingSystem: true, systemError: null });
    try {
      const systemInfo = await window.coreshift.system.refresh();
      set({ systemInfo, loadingSystem: false });
    } catch (err) {
      set({
        loadingSystem: false,
        systemError: err instanceof Error ? err.message : String(err)
      });
    }
  },

  pushSample: (sample) =>
    set((state) => {
      const max = state.settings.historyPoints;
      const next = [...state.samples, sample];
      if (next.length > max) next.splice(0, next.length - max);
      return { samples: next };
    }),

  updateSettings: async (patch) => {
    const updated = await window.coreshift.settings.update(patch);
    set((state) => {
      const trimmed =
        state.samples.length > updated.historyPoints
          ? state.samples.slice(-updated.historyPoints)
          : state.samples;
      return { settings: updated, samples: trimmed };
    });
  },

  setAutostart: async (enabled) => {
    const res = await window.coreshift.app.setAutostart(enabled);
    const current = get().appInfo;
    if (current) {
      set({ appInfo: { ...current, autostart: res.autostart } });
    }
  },

  detectOptimizations: async (ids) => {
    set({ detecting: true });
    try {
      const results = await window.coreshift.optimizations.detect(ids);
      set((state) => {
        const next = { ...state.detections };
        for (const r of results) next[r.id] = r;
        return { detections: next, detecting: false };
      });
    } catch {
      set({ detecting: false });
    }
  },

  simulateOptimizations: async (ids) => {
    set({ simulating: true });
    try {
      const plan = await window.coreshift.optimizations.simulate(ids);
      set({ simulationPlan: plan, simulating: false });
      return plan;
    } catch (err) {
      set({ simulating: false });
      throw err;
    }
  },

  clearSimulation: () => set({ simulationPlan: null })
}));
