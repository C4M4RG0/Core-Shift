import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DriversCenterService,
  type DriversCenterAdapters,
  type PnpUtilInstallResult
} from '@core/drivers-center/drivers-center-service';
import { buildZipBuffer } from '@core/drivers-center/inf-package';
import type { MotherboardComponentPackage } from '@core/drivers-center/motherboard-catalog';
import type { GpuDriverFeedProvider } from '@core/gpu-drivers/compatibility';
import { GpuDriversService, type GpuInstallerAdapters } from '@core/gpu-drivers/gpu-drivers-service';
import type { HardwareCollector } from '@core/hardware/collector';
import { CoreDatabase } from '@core/storage/database';
import { driversCenterStartArgsSchema } from '@shared/schemas/ipc';
import type { PnpScanRawPayload } from '@shared/types/drivers-center';

let dir: string;
let db: CoreDatabase;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'coreshift-v304-e1-'));
  db = new CoreDatabase(':memory:');
});
afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

const OLD_VERSION = '22.100.0.1';
const NEW_VERSION = '23.80.0.7';
const spawnError = (code: string) =>
  Object.assign(new Error(`spawn C:\\Users\\Jose\\AppData\\Local\\Temp\\x\\installer.exe ${code}`), { code });

/** Todos os adaptadores são falsos: nada é baixado, executado ou alterado no Windows. */
async function makeDrivers(delivery: 'assisted-inf' | 'assisted-exe', devices = 1) {
  let version = OLD_VERSION;
  const adapters = {
    scanPnp: vi.fn(async () => ({
      platform: {
        computerManufacturer: 'x', computerModel: 'x', boardManufacturer: 'ASUSTeK COMPUTER INC.', boardProduct: 'x', boardRevision: null,
        chassis: 'desktop', platformType: 'custom-desktop', windowsCaption: 'Windows 11', windowsVersion: '10.0.22631',
        windowsBuild: 22631, windowsArch: 'x64', userIsAdmin: false
      },
      // Instalador .exe: periférico real do catálogo (Logitech G403 HERO), a única entrega desse tipo ativa hoje
      devices: delivery === 'assisted-exe' ? [{
        instanceId: 'USB\\VID_046D&PID_C08F&MI_00\\6&1', name: 'G403 HERO', deviceClass: 'HIDClass', manufacturer: 'Logitech',
        hardwareIds: ['USB\\VID_046D&PID_C08F&MI_00'], compatibleIds: [], driverVersion: '1.0', driverProvider: 'Microsoft',
        driverInfName: null, driverDate: null, problemCode: 0, busType: 'USB', vid: '046D', pid: 'C08F', usbInterface: '00',
        ven: null, dev: null, subsys: null, isComposite: false, isBluetooth: false
      }] : Array.from({ length: devices }, (_, n) => ({
        instanceId: `PCI\\VEN_8086&DEV_2725&SUBSYS_00248086\\${n}`, name: `Wi-Fi ${n}`, deviceClass: 'Net', manufacturer: 'Intel',
        hardwareIds: ['PCI\\VEN_8086&DEV_2725'], compatibleIds: [], driverVersion: version, driverProvider: 'Intel',
        driverInfName: 'oem12.inf', driverDate: null, problemCode: 0, busType: 'PCI', vid: null, pid: null, usbInterface: null,
        ven: '8086', dev: '2725', subsys: '00248086', isComposite: false, isBluetooth: false
      })),
      companionApps: []
    }) as unknown as PnpScanRawPayload),
    downloadOfficialFile: vi.fn(async (_url: string, dest: string) =>
      writeFileSync(dest, buildZipBuffer({ 'a.inf': '[Version]\r\nCatalogFile=a.cat\r\n', 'a.cat': 'x' }))
    ),
    computeSha256: async () => 'a'.repeat(64),
    verifySignature: async () => ({ valid: true, status: 'Valid', signerSubject: 'CN=Intel Corporation' }),
    exportCurrentDriver: async () => ({ exported: false, backupPath: null, detail: '' }),
    installInfDriver: vi.fn(async (): Promise<PnpUtilInstallResult> => {
      version = NEW_VERSION;
      return { exitCode: 0, stdout: '', stderr: '', rebootRequired: false, keptByWindows: false };
    }),
    runOfficialInstaller: vi.fn(async () => ({ exitCode: 0 })),
    createRestorePoint: vi.fn(async () => ({ ok: true, message: 'Ponto criado.' })),
    openExternalUrl: async () => {}
  };
  const catalog = [{
    offerId: 'intel-wifi', category: 'wifi', title: 'Intel Wi-Fi', ven: '8086', devs: ['2725'], sourceLabel: 'Intel Oficial',
    sourceUrl: 'https://www.intel.com/content/www/us/en/download/19351/wifi.html', delivery: 'assisted-inf',
    downloadUrl: 'https://downloadmirror.intel.com/test/wifi.zip',
    expectedPublisher: 'Intel Corporation', expectedSha256: null, proposedVersion: NEW_VERSION, minWindowsBuild: 19041,
    supportedArch: ['x64'], requiresReboot: false
  }] as unknown as MotherboardComponentPackage[];
  const svc = new DriversCenterService(
    db, adapters as unknown as DriversCenterAdapters, undefined, undefined, catalog, undefined, join(dir, 'b'), join(dir, 'l')
  );
  const report = await svc.scan();
  const selections = [...report.peripherals, ...report.motherboard].map((d) => ({
    deviceId: d.deviceId, offerId: d.offers.find((o) => o.selectable && o.delivery === delivery)!.offerId
  }));
  expect(selections).toHaveLength(devices);
  const start = async (over: object = {}) => {
    await svc.startQueue({ selections, createRestorePoint: true, confirmed: true, ...over });
    await svc.waitForIdle();
    return svc.getQueueState();
  };
  const touched = () =>
    adapters.downloadOfficialFile.mock.calls.length +
    adapters.installInfDriver.mock.calls.length +
    adapters.runOfficialInstaller.mock.calls.length;
  return { svc, adapters, start, touched };
}

describe('v3.0.4 Etapa 1 — ponto de restauração pedido pelo usuário', () => {
  const FAILURES: Array<[string, () => Promise<{ ok: boolean; message: string }>]> = [
    ['ok: false', async () => ({ ok: false, message: 'Proteção do Sistema desativada.' })],
    ['exceção', async () => { throw new Error('Proteção do Sistema desativada.'); }]
  ];

  it.each(FAILURES)('%s: nada é baixado nem instalado até a decisão', async (_label, fail) => {
    const t = await makeDrivers('assisted-inf');
    t.adapters.createRestorePoint.mockImplementation(fail);
    const q = await t.start();
    expect(t.touched()).toBe(0);
    expect(q).toMatchObject({ running: false, awaitingRestorePointDecision: true });
    expect(q.restorePointMessage).toContain('Proteção do Sistema desativada');
    expect(q.items[0]).toMatchObject({ status: 'not-started' });
  });

  it.each(FAILURES)('%s: continuar sem o ponto instala', async (_label, fail) => {
    const t = await makeDrivers('assisted-inf');
    t.adapters.createRestorePoint.mockImplementation(fail);
    const q = await t.start({ continueIfRestorePointFails: true });
    expect(q).toMatchObject({ awaitingRestorePointDecision: false });
    expect(q.items[0]!.status).toBe('installed');
    expect(q.restorePointMessage).toMatch(/sem ponto de restauração/);
  });

  it('ponto criado instala; opção desmarcada não tenta criar nem pergunta', async () => {
    const t = await makeDrivers('assisted-inf');
    expect((await t.start()).items[0]!.status).toBe('installed');
    const u = await makeDrivers('assisted-inf');
    const q = await u.start({ createRestorePoint: false });
    expect(u.adapters.createRestorePoint).not.toHaveBeenCalled();
    expect(q).toMatchObject({ awaitingRestorePointDecision: false, items: [{ status: 'installed' }] });
  });

  it('o canal aceita a decisão e continua recusando campos desconhecidos', () => {
    const base = { selections: [{ deviceId: 'dev-1', offerId: 'offer-1' }], createRestorePoint: true, confirmed: true };
    expect(driversCenterStartArgsSchema.safeParse({ ...base, continueIfRestorePointFails: true }).success).toBe(true);
    expect(driversCenterStartArgsSchema.safeParse(base).success).toBe(true);
    expect(driversCenterStartArgsSchema.safeParse({ ...base, outro: true }).success).toBe(false);
  });
});

describe('v3.0.4 Etapa 1 — parar após o item atual', () => {
  it.each<[string, boolean]>([['ponto criado', true], ['ponto recusado', false]])(
    'pedido durante o ponto de restauração (%s): nenhum item começa e não há pergunta',
    async (_label, ok) => {
      const t = await makeDrivers('assisted-inf', 2);
      t.adapters.createRestorePoint.mockImplementation(async () => {
        t.svc.requestStopAfterCurrent();
        return { ok, message: 'x' };
      });
      const q = await t.start();
      expect(t.touched()).toBe(0);
      expect(q.awaitingRestorePointDecision).toBe(false);
      expect(q.items.map((i) => i.status)).toEqual(['not-started', 'not-started']);
      expect(q.items[0]!.message).toMatch(/a pedido do usuário/);
    }
  );

  it('pedido durante o primeiro item: ele termina e o segundo não começa', async () => {
    const t = await makeDrivers('assisted-inf', 2);
    const install = t.adapters.installInfDriver.getMockImplementation()!;
    t.adapters.installInfDriver.mockImplementation(async () => {
      t.svc.requestStopAfterCurrent();
      return install();
    });
    expect((await t.start()).items.map((i) => i.status)).toEqual(['installed', 'not-started']);
  });
});

describe('v3.0.4 Etapa 1 — instalador que exige administrador', () => {
  it.each<[string, () => Promise<{ exitCode: number }>]>([
    ['EACCES', async () => { throw spawnError('EACCES'); }],
    ['EPERM', async () => { throw spawnError('EPERM'); }],
    ['código 740', async () => ({ exitCode: 740 })]
  ])('%s: orienta a abrir como administrador, sem caminho pessoal', async (_label, run) => {
    const t = await makeDrivers('assisted-exe');
    t.adapters.runOfficialInstaller.mockImplementation(run);
    const item = (await t.start()).items[0]!;
    expect(item.status).toBe('failed');
    expect(item.message).toMatch(/administrador.*Nada foi instalado/s);
    expect(item.message).not.toMatch(/Users|Jose/);
    expect(item.fallbackManualUrl).toContain('logitechg.com');
  });

  it('outra falha ao abrir não culpa a permissão nem mostra o caminho pessoal', async () => {
    const t = await makeDrivers('assisted-exe');
    t.adapters.runOfficialInstaller.mockRejectedValue(spawnError('ENOENT'));
    const item = (await t.start()).items[0]!;
    expect(item.message).toContain('ENOENT');
    expect(item.message).not.toMatch(/administrador|Jose/);
  });

  it('erro de permissão ao baixar não é confundido com falta de administrador', async () => {
    const t = await makeDrivers('assisted-exe');
    t.adapters.downloadOfficialFile.mockRejectedValue(Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES' }));
    expect((await t.start()).items[0]!.message).not.toMatch(/administrador/);
  });
});

describe('v3.0.4 Etapa 1 — driver instalado não aparece como falha', () => {
  it('consulta final sem resposta: inconclusivo', async () => {
    const t = await makeDrivers('assisted-inf');
    t.adapters.scanPnp.mockRejectedValue(new Error('TIMEOUT'));
    const item = (await t.start()).items[0]!;
    expect(item.status).toBe('inconclusive');
    expect(item.message).toMatch(/instalado.*não pôde ser confirmada/s);
    expect(item.fallbackManualUrl).toBeNull();
  });

  it('código 259: mantido pelo Windows, mesmo sem a consulta final', async () => {
    const t = await makeDrivers('assisted-inf');
    t.adapters.installInfDriver.mockResolvedValue({ exitCode: 259, stdout: '', stderr: '', rebootRequired: false, keptByWindows: true });
    t.adapters.scanPnp.mockRejectedValue(new Error('TIMEOUT'));
    const item = (await t.start()).items[0]!;
    expect(item.status).toBe('kept-by-windows');
    expect(item.message).toContain(OLD_VERSION);
  });

  it('código de erro real continua sendo falha', async () => {
    const t = await makeDrivers('assisted-inf');
    t.adapters.installInfDriver.mockResolvedValue({ exitCode: 5, stdout: '', stderr: '', rebootRequired: false, keptByWindows: false });
    expect((await t.start()).items[0]!.status).toBe('failed');
  });
});

describe('v3.0.4 Etapa 1 — placa de vídeo', () => {
  function makeGpu(packageType: 'driver+software' | 'software-only', run: () => Promise<{ exitCode: number }>) {
    const state = { driver: '32.0.15.6636', failQuery: false, appInstalled: true };
    const hardware = {
      getSystemInfo: async () => {
        if (state.failQuery) throw new Error('TIMEOUT');
        return {
          os: { isWindows11: true, build: 26100, displayVersion: '24H2', architecture: 'x64' },
          board: { chassis: 'desktop', hasBattery: false, systemManufacturer: 'x' },
          gpus: [{
            name: 'NVIDIA GeForce RTX 4080', vendor: 'NVIDIA', driverVersion: state.driver, driverDate: null, vramBytes: null,
            pnpDeviceId: 'PCI\\VEN_10DE&DEV_2704&SUBSYS_00000000&REV_A1\\4&1', status: 'OK'
          }]
        };
      }
    } as unknown as HardwareCollector;
    const pkg = {
      offerId: 'nv', title: 'NVIDIA 572.16', packageType, branch: 'recommended', version: packageType === 'software-only' ? null : '572.16',
      releaseDate: null, sourceLabel: 'NVIDIA', officialPageUrl: 'https://www.nvidia.com/Download/index.aspx',
      downloadUrl: 'https://us.download.nvidia.com/x/setup.exe', expectedSha256: null, expectedPublisher: 'NVIDIA Corporation', installerArgs: []
    };
    const feed = {
      lookup: async () => ({
        driverPackage: packageType === 'software-only' ? null : pkg,
        appPackage: packageType === 'software-only' ? pkg : null,
        manualFallbackUrl: pkg.officialPageUrl
      })
    } as unknown as GpuDriverFeedProvider;
    const none = { installed: false, name: null, version: null, executablePath: null };
    const adapters = {
      detectSoftware: async () => ({ amd: none, nvidia: { ...none, installed: state.appInstalled } }),
      downloadOfficialFile: async (_u: string, dest: string) => writeFileSync(dest, 'x'),
      verifySignature: async () => ({ valid: true, status: 'Valid', signerSubject: 'CN=NVIDIA Corporation' }),
      runInteractiveInstaller: run,
      openExternalUrl: async () => {},
      launchLocalApp: async () => {}
    } as unknown as GpuInstallerAdapters;
    const svc = new GpuDriversService(hardware, db, adapters, feed);
    const install = async () => {
      const gpu = (await svc.getStatus()).gpus[0]!;
      await svc.startOffer(gpu.gpuId, 'nv', true);
      await svc.waitForIdle();
      return svc.getJobState();
    };
    return { svc, state, install };
  }

  it('consulta final sem resposta: inconclusivo; com código de erro continua falha', async () => {
    let code = 0;
    const t = makeGpu('driver+software', async () => { t.state.failQuery = true; return { exitCode: code }; });
    expect(await t.install()).toMatchObject({ status: 'inconclusive', message: expect.stringMatching(/não pôde ser confirmada/) });
    t.state.failQuery = false;
    code = 7;
    expect(await t.install()).toMatchObject({ status: 'failed', message: expect.stringContaining('código 7') });
  });

  it('EACCES orienta a abrir como administrador, sem caminho pessoal', async () => {
    const job = await makeGpu('driver+software', async () => { throw spawnError('EACCES'); }).install();
    expect(job.status).toBe('failed');
    expect(job.message).toMatch(/administrador.*Nada foi instalado/s);
    expect(job.message).not.toContain('Jose');
  });

  it('pacote com driver só confirma a pendência quando o driver muda, mesmo com o aplicativo já instalado', async () => {
    const t = makeGpu('driver+software', async () => ({ exitCode: 3010 }));
    expect((await t.install()).status).toBe('reboot-required');
    expect((await t.svc.getStatus()).pendingUpdates[0]!.status).toBe('pending-reboot');
    t.state.driver = '32.0.15.7216';
    expect((await t.svc.getStatus()).pendingUpdates[0]!.status).toBe('confirmed');
  });

  it('pendência gravada pela 3.0.3 com driver e aplicativo também espera o driver', async () => {
    const t = makeGpu('driver+software', async () => ({ exitCode: 3010 }));
    const { gpuId, name } = (await t.svc.getStatus()).gpus[0]!;
    db.upsertPendingGpuUpdate({
      id: 'antiga', gpuId, gpuName: name, vendor: 'NVIDIA', expectedDriverVersion: '572.16', expectedAppName: 'NVIDIA 572.16',
      previousDriverVersion: '566.36', createdAt: 1, status: 'pending-reboot', resolvedAt: null
    });
    expect((await t.svc.getStatus()).pendingUpdates[0]!.status).toBe('pending-reboot');
  });

  it('pacote só de aplicativo continua confirmado pelo aplicativo', async () => {
    const t = makeGpu('software-only', async () => ({ exitCode: 3010 }));
    t.state.appInstalled = false;
    expect((await t.install()).status).toBe('reboot-required');
    t.state.appInstalled = true;
    expect((await t.svc.getStatus()).pendingUpdates[0]!.status).toBe('confirmed');
  });
});

describe('v3.0.4 Etapa 1 — tela de Drivers', () => {
  it('mostra o motivo e as duas escolhas quando o ponto de restauração falha', async () => {
    const { DriversRestorePointDecisionPanel } = await import('@renderer/components/drivers/DriversQueuePanel');
    const html = renderToStaticMarkup(
      React.createElement(DriversRestorePointDecisionPanel, {
        message: 'Proteção do Sistema desativada.', busy: false, onContinue: () => {}, onCancel: () => {}
      })
    );
    expect(html).toMatch(/Proteção do Sistema desativada.*Continuar sem ponto de restauração.*Cancelar/s);
    const page = readFileSync('src/renderer/pages/DriversPage.tsx', 'utf8');
    expect(page).toContain('queue?.awaitingRestorePointDecision');
    expect(page).toContain('continueIfRestorePointFails: true');
  });

  it('a revisão avisa quando o CoreShift não está como administrador, sem bloquear', async () => {
    const { DriversReviewPanel } = await import('@renderer/components/drivers/DriversQueuePanel');
    const render = (userIsAdmin: boolean) =>
      renderToStaticMarkup(
        React.createElement(DriversReviewPanel, {
          selectedPairs: [], createRestorePoint: true, starting: false, isRunning: false, userIsAdmin,
          onChangeRestorePoint: () => {}, onConfirmStart: () => {}, onCancel: () => {}
        })
      );
    expect(render(false)).toMatch(/não está aberto como administrador/);
    expect(render(false)).not.toMatch(/<button[^>]*\sdisabled=""[^>]*>[^<]*(?:<[^>]*>)*Confirmar e iniciar/);
    expect(render(true)).not.toMatch(/não está aberto como administrador/);
  });
});
