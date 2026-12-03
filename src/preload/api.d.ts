import type { CoreShiftApi } from './index';

declare global {
  interface Window {
    readonly coreshift: CoreShiftApi;
  }
}

export {};
