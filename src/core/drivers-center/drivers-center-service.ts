import crypto from 'node:crypto';
import fs from 'node:fs';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import {
  formatSignatureAuditNote,
  verifyFileAuthenticode,
  type AppliedSignatureTrust,
  type PackageSignatureTrustOptions
} from '@core/security/authenticode';
import {
  cleanupStagingDir,
  computeFileSha256,
  createRestrictedStagingDir,
  FILE_TAMPERED_REASON,
  verifySha256BeforeExecution
} from '@core/security/verified-staging';
import { runInstallerExplainingElevation } from '@core/security/elevation-error';
import { redactPersonalPathsFromError } from '@shared/lib/error-translator';
import { sanitizeConsoleOutput } from '@core/security/console-encoding';
import { runBinary, runLongBinary } from '@core/security/exec';
import { downloadOfficialFileSafe } from '@core/security/safe-download';
import { globalWindowsOpLock } from '@core/security/windows-op-lock';
import { runScriptJson } from '@core/security/powershell';
import type { CoreDatabase } from '@core/storage/database';
import type { AppLogger } from '@core/storage/logger';
import type {
  DriverBackupMigrationResult,
  DriverBackupRecord,
  DriverOffer,
  DriverQueueItemState,
  DriverQueueStartRequest,
  DriverQueueState,
  DriversCenterScanReport,
  PendingDriverRebootRecord,
  PnpScanRawPayload,
  ResolvedDriverDevice
} from '@shared/types/drivers-center';
import { DriverBackupManager } from './driver-backup-manager';
import {
  extractZipSafely,
  resolveExtractedInfAndCatalog,
  type ResolvedInfPackage
} from './inf-package';
import {
  MOTHERBOARD_COMPONENT_CATALOG,
  type MotherboardComponentPackage
} from './motherboard-catalog';
import { compareVersions, PERIPHERALS_BY_MODEL_ID, resolvePeripherals } from './peripherals-catalog';
import {
  buildOrderedHardwareIds,
  classifyComponentCategory,
  evaluateMotherboardDevices
} from './compatibility-evaluator';
import {
  findMotherboardProfile,
  resolveBoardRevisionState
} from './board-profiles';
import { buildDriversScanLogJsonl } from './scan-log';
import {
  DefaultDriverDiscoveryProvider,
  toSourceSummary,
  type CatalogSearchResponse,
  type DriverDiscoveryProvider,
  type OemSearchResponse,
  type WuaSearchResponse
} from './source-discovery';

export const OFFICIAL_DRIVER_DOWNLOAD_HOSTS = [
  'downloadmirror.intel.com',
  'download01.logi.com',
  'drivers.amd.com',
  'catalog.update.microsoft.com',
  'www.realtek.com'
] as const;

export function isOfficialDriverDownloadUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== 'https:') return false;
    const host = u.hostname.toLowerCase();
    return OFFICIAL_DRIVER_DOWNLOAD_HOSTS.some((h) => host === h || host.endsWith(`.${h}`));
  } catch {
    return false;
  }
}

export interface DriverSignatureCheck {
  valid: boolean;
  status: string;
  signerSubject: string | null;
  thumbprint?: string | null;
  issuer?: string | null;
  organization?: string | null;
  appliedTrustType?: AppliedSignatureTrust;
  reason?: string;
}

export interface DriverBackupExportResult {
  exported: boolean;
  backupPath: string | null;
  detail: string;
}

export interface PnpUtilInstallResult {
  exitCode: number;
  stdout: string;
  stderr: string;
  rebootRequired: boolean;
  keptByWindows: boolean;
}

export interface DriversCenterAdapters {
  scanPnp(): Promise<PnpScanRawPayload>;
  downloadOfficialFile(
    url: string,
    destPath: string,
    onProgress?: (pct: number | null) => void
  ): Promise<void>;
  computeSha256(filePath: string): Promise<string>;
  verifySignature(
    filePath: string,
    expectedPublisher: string,
    opts?: PackageSignatureTrustOptions
  ): Promise<DriverSignatureCheck>;
  exportCurrentDriver(infName: string, destDir: string): Promise<DriverBackupExportResult>;
  installInfDriver(infPath: string): Promise<PnpUtilInstallResult>;
  runOfficialInstaller(filePath: string, args: readonly string[]): Promise<{ exitCode: number }>;
  createRestorePoint(): Promise<{ ok: boolean; message: string }>;
  openExternalUrl(url: string): Promise<void>;
}

async function downloadWithValidatedRedirects(
  url: string,
  destPath: string,
  maxRedirects: number,
  onProgress?: (pct: number | null) => void
): Promise<void> {
  await downloadOfficialFileSafe(url, destPath, {
    maxRedirects,
    onProgress: (pct) => onProgress?.(pct),
    validateUrl: (u) => {
      if (!isOfficialDriverDownloadUrl(u)) {
        throw new Error(`DOWNLOAD_HOST_BLOCKED: URL fora da allowlist oficial (${u}).`);
      }
    }
  });
}

export function createDefaultDriversCenterAdapters(
  openExternalUrl: (url: string) => Promise<void>
): DriversCenterAdapters {
  return {
    async scanPnp() {
      return runScriptJson<PnpScanRawPayload>('pnp-devices', {}, 35000);
    },

    async downloadOfficialFile(url, destPath, onProgress) {
      await downloadWithValidatedRedirects(url, destPath, 5, onProgress);
    },

    computeSha256(filePath) {
      return computeFileSha256(filePath);
    },

    async verifySignature(filePath, expectedPublisher, opts) {
      return verifyFileAuthenticode(filePath, expectedPublisher, opts);
    },

    async exportCurrentDriver(infName, destDir) {
      if (!/^oem\d+\.inf$/i.test(infName)) {
        return {
          exported: false,
          backupPath: null,
          detail: `Pacote atual (${infName}) é um driver nativo/inbox do Windows ou não exportável pelo PnPUtil; reversão via Driver Store não aplicável.`
        };
      }
      await fs.promises.mkdir(destDir, { recursive: true });
      const res = await runBinary('pnputil', ['/export-driver', infName, destDir], { timeoutMs: 45000, encoding: 'oem' });
      if (res.exitCode === 0) {
        return {
          exported: true,
          backupPath: destDir,
          detail: `Pacote anterior (${infName}) exportado com sucesso para recuperação.`
        };
      }
      return {
        exported: false,
        backupPath: null,
        detail: `Não foi possível exportar ${infName} (código ${res.exitCode}). Reversão local indisponível para este pacote.`
      };
    },

    async installInfDriver(infPath) {
      // Usa PnPUtil documentado sem /force via runLongBinary (sem encerramento forçado em 2 min)
      const res = await runLongBinary('pnputil', ['/add-driver', infPath, '/install'], {
        encoding: 'oem',
        expectedDurationMs: 120_000
      });
      // Códigos oficiais do PnPUtil (independentes do idioma):
      // 3010 = ERROR_SUCCESS_REBOOT_REQUIRED; 259 = ERROR_NO_MORE_ITEMS (driver já instalado / melhor correspondência)
      const rebootRequired = res.exitCode === 3010;
      const keptByWindows = res.exitCode === 259;
      return {
        exitCode: res.exitCode,
        stdout: sanitizeConsoleOutput(res.stdout, 4000),
        stderr: sanitizeConsoleOutput(res.stderr, 1000),
        rebootRequired,
        keptByWindows
      };
    },

    runOfficialInstaller(filePath, args) {
      return new Promise((resolve, reject) => {
        const child = spawn(filePath, [...args], { windowsHide: false });
        child.once('error', reject);
        child.once('close', (code) => resolve({ exitCode: code ?? 1 }));
      });
    },

    async createRestorePoint() {
      const res = await runBinary(
        'powershell',
        [
          '-NoLogo',
          '-NoProfile',
          '-NonInteractive',
          '-Command',
          "[Console]::OutputEncoding = [Text.Encoding]::UTF8; try { Checkpoint-Computer -Description 'CoreShift Drivers' -RestorePointType 'DEVICE_DRIVER_INSTALL' -ErrorAction Stop; Write-Output 'CREATED' } catch { Write-Error $_.Exception.Message; exit 1 }"
        ],
        { timeoutMs: 60000, encoding: 'utf8' }
      );
      if (res.exitCode === 0 && /CREATED/i.test(res.stdout)) {
        return { ok: true, message: 'Ponto de restauração criado antes da atualização de drivers.' };
      }
      return {
        ok: false,
        message: 'Ponto de restauração não pôde ser criado (Proteção do Sistema desativada, limite de 24h ou sessão sem elevação).'
      };
    },

    openExternalUrl
  };
}

export class DriversCenterService {
  private confirmedModels = new Map<string, string>();
  private confirmedBoardRevision: string | null = null;
  private lastDevicesById = new Map<string, ResolvedDriverDevice>();
  private lastRawDevices: PnpScanRawPayload['devices'] = [];
  private lastReport: DriversCenterScanReport | null = null;
  private lastSessionId = `drv-sess-${crypto.randomBytes(4).toString('hex')}`;
  private lastTotalDurationMs = 0;
  private lastScanCompleteness: 'complete' | 'partial' | 'canceled' = 'complete';
  private activeDiscoveryAbort: AbortController | null = null;
  private lastWuaResponse: WuaSearchResponse | null = null;
  private lastCatalogResponses = new Map<string, CatalogSearchResponse>();
  private lastOemResponses = new Map<string, OemSearchResponse>();
  private lastOnlineDiscoveryExecuted = false;
  private queue: DriverQueueState = {
    runId: null,
    running: false,
    stopAfterCurrent: false,
    startedAt: null,
    finishedAt: null,
    restorePointMessage: null,
    awaitingRestorePointDecision: false,
    items: []
  };
  private activeRunPromise: Promise<void> | null = null;
  private readonly backupManager: DriverBackupManager;

  constructor(
    private readonly db: CoreDatabase,
    private readonly adapters: DriversCenterAdapters,
    private readonly logger?: AppLogger,
    private readonly onQueueChanged?: (state: DriverQueueState) => void,
    private readonly motherboardCatalog: readonly MotherboardComponentPackage[] = MOTHERBOARD_COMPONENT_CATALOG,
    private readonly discoveryProvider: DriverDiscoveryProvider = new DefaultDriverDiscoveryProvider(),
    backupBaseDir?: string,
    legacyBackupTempDir?: string
  ) {
    this.backupManager = new DriverBackupManager(backupBaseDir, logger, legacyBackupTempDir);
    // Migra backups legados de %TEMP%\coreshift-drivers-backup na primeira execução (sem sobrescrever)
    this.backupManager.migrateLegacyTempBackups();
  }

  getBackupBaseDir(): string {
    return this.backupManager.getBaseDir();
  }

  migrateLegacyBackups(force = false): DriverBackupMigrationResult {
    return this.backupManager.migrateLegacyTempBackups(force);
  }

  listBackups(): DriverBackupRecord[] {
    return this.backupManager.listBackups();
  }

  getBackupRecord(backupId: string): DriverBackupRecord | null {
    return this.backupManager.getBackupById(backupId);
  }

  removeBackup(
    backupId: string,
    confirmed: true,
    opts?: { confirmOriginal?: boolean }
  ): { removed: boolean; record: DriverBackupRecord | null; message: string } {
    const res = this.backupManager.removeBackup(backupId, confirmed, opts);
    if (res.removed && res.record) {
      try {
        this.db.recordOperation({
          id: `op-drv-bkp-rm-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
          ts: Date.now(),
          kind: 'apply',
          optimizationIds: [res.record.deviceId],
          summary: `Backup${res.record.isOriginal ? ' Original' : ''} de driver removido (${res.record.deviceName}; instanceId=${res.record.instanceId}; inf=${res.record.infName})`
        });
      } catch {
        // ignore
      }
    }
    return res;
  }

  cancelDiscovery(): { canceled: boolean } {
    if (this.activeDiscoveryAbort) {
      this.activeDiscoveryAbort.abort();
      this.activeDiscoveryAbort = null;
      return { canceled: true };
    }
    return { canceled: false };
  }

  getQueueState(): DriverQueueState {
    return {
      ...this.queue,
      items: this.queue.items.map((i) => ({ ...i }))
    };
  }

  async waitForIdle(): Promise<void> {
    if (this.activeRunPromise) {
      await this.activeRunPromise;
    }
  }

  async confirmBoardRevision(revision: string): Promise<DriversCenterScanReport> {
    this.confirmedBoardRevision = revision.trim();
    this.logger?.info('drivers-center', `Revisão da placa-mãe confirmada pelo usuário: ${this.confirmedBoardRevision}`);
    // Reexecuta avaliação usando a revisão confirmada
    return this.scan({ queryOnlineSources: this.lastOnlineDiscoveryExecuted, forceRefresh: false });
  }

  exportScanLog(appVersion = '1.5.2'): string {
    if (!this.lastReport) {
      throw new Error('NO_SCAN_AVAILABLE: Execute uma varredura antes de exportar o log.');
    }
    return buildDriversScanLogJsonl({
      appVersion,
      sessionId: this.lastSessionId,
      report: this.lastReport,
      rawDevices: this.lastRawDevices,
      totalDurationMs: this.lastTotalDurationMs,
      scanCompleteness: this.lastScanCompleteness
    });
  }

  async scan(opts?: { queryOnlineSources?: boolean; forceRefresh?: boolean }): Promise<DriversCenterScanReport> {
    const startedAt = Date.now();
    this.lastSessionId = `drv-sess-${crypto.randomBytes(4).toString('hex')}`;
    const raw = await this.adapters.scanPnp();
    this.lastRawDevices = raw.devices;
    const ignored = this.db.listIgnoredDriverVersions();
    const queryOnline = Boolean(opts?.queryOnlineSources);
    const forceRefresh = Boolean(opts?.forceRefresh);

    // Resolve revisão da placa-mãe (detectada vs. informada pelo usuário vs. desconhecida)
    const revState = resolveBoardRevisionState(raw.platform.boardRevision, this.confirmedBoardRevision);
    const boardProfile = findMotherboardProfile(raw.platform);
    const enrichedPlatform = {
      ...raw.platform,
      boardRevision: revState.revision,
      boardRevisionSource: revState.source,
      boardRevisionOptions: boardProfile ? boardProfile.revisions.map((r) => r.revision) : []
    };

    // Reconcilia pendências pós-reinicialização comparando com o driver ativo atual
    this.reconcilePendingReboots(raw);

    let scanCompleteness: 'complete' | 'partial' | 'canceled' = queryOnline ? 'complete' : 'partial';

    if (queryOnline) {
      this.activeDiscoveryAbort?.abort();
      const abort = new AbortController();
      this.activeDiscoveryAbort = abort;

      try {
        // 1. Consulta Windows Update Agent sob demanda (uma vez por varredura)
        this.lastWuaResponse = await this.discoveryProvider.queryWindowsUpdateAgent(abort.signal, forceRefresh);

        // 2. Consulta OEM e Microsoft Update Catalog por componente não-armazenamento
        for (const dev of raw.devices) {
          if (abort.signal.aborted) {
            scanCompleteness = 'canceled';
            break;
          }
          const cat = classifyComponentCategory(dev);
          if (!cat || cat === 'storage' || cat === 'gpu-audio') continue;

          const orderedIds = buildOrderedHardwareIds(dev);
          const [oemRes, catRes] = await Promise.all([
            this.discoveryProvider.queryOemSource(enrichedPlatform, dev, abort.signal, forceRefresh),
            this.discoveryProvider.queryMicrosoftCatalog(orderedIds, abort.signal, forceRefresh)
          ]);
          this.lastOemResponses.set(dev.instanceId, oemRes);
          this.lastCatalogResponses.set(dev.instanceId, catRes);
        }
        this.lastOnlineDiscoveryExecuted = true;
      } finally {
        if (this.activeDiscoveryAbort === abort) {
          this.activeDiscoveryAbort = null;
        }
      }
    }

    const peripherals = resolvePeripherals(
      raw.devices,
      raw.companionApps,
      this.confirmedModels,
      ignored
    );

    const motherboard = evaluateMotherboardDevices({
      platform: enrichedPlatform,
      devices: raw.devices,
      ignoredVersions: ignored,
      onlineDiscoveryExecuted: this.lastOnlineDiscoveryExecuted,
      wuaResponse: this.lastWuaResponse,
      catalogResponsesByInstance: this.lastCatalogResponses,
      oemResponsesByInstance: this.lastOemResponses,
      vendorCatalog: this.motherboardCatalog
    });

    this.lastDevicesById.clear();
    for (const d of [...peripherals, ...motherboard]) {
      this.lastDevicesById.set(d.deviceId, d);
    }

    const pendingReboots = this.db.listPendingDriverReboots(false);
    const now = Date.now();
    this.lastTotalDurationMs = now - startedAt;
    this.lastScanCompleteness = scanCompleteness;

    const discoverySourcesSummary = [
      this.lastWuaResponse
        ? toSourceSummary(
            'windows-update-agent',
            'Windows Update Agent',
            this.lastWuaResponse.status,
            this.lastWuaResponse.consultedAt,
            this.lastWuaResponse.candidates.length,
            this.lastWuaResponse.detail,
            this.lastWuaResponse.fromCache
          )
        : toSourceSummary(
            'windows-update-agent',
            'Windows Update Agent',
            'not-consulted',
            now,
            0,
            'Consulta sob demanda disponível.'
          ),
      toSourceSummary(
        'microsoft-update-catalog',
        'Microsoft Update Catalog',
        this.lastOnlineDiscoveryExecuted
          ? this.lastCatalogResponses.size > 0
            ? Array.from(this.lastCatalogResponses.values())[0]!.status
            : 'no-results'
          : 'not-consulted',
        now,
        Array.from(this.lastCatalogResponses.values()).reduce((a, r) => a + r.candidates.length, 0),
        this.lastOnlineDiscoveryExecuted
          ? `Consultado para ${this.lastCatalogResponses.size} componente(s) por Hardware ID.`
          : 'Consulta complementar sob demanda disponível.'
      )
    ];

    const report: DriversCenterScanReport = {
      scannedAt: now,
      sessionId: this.lastSessionId,
      scanCompleteness,
      totalDurationMs: this.lastTotalDurationMs,
      onlineDiscoveryExecuted: this.lastOnlineDiscoveryExecuted,
      discoverySourcesSummary,
      platform: enrichedPlatform,
      peripherals,
      motherboard,
      pendingReboots,
      ignoredCount: ignored.length
    };
    this.lastReport = report;
    return report;
  }

  async confirmDeviceModel(instanceId: string, modelId: string): Promise<DriversCenterScanReport> {
    if (!PERIPHERALS_BY_MODEL_ID.has(modelId)) {
      throw new Error('INVALID_MODEL: Modelo informado não consta no catálogo verificado.');
    }
    this.confirmedModels.set(instanceId, modelId);
    this.logger?.info('drivers-center', `Modelo confirmado pelo usuário: ${instanceId} -> ${modelId}`);
    return this.scan();
  }

  async ignoreOfferVersion(deviceId: string, offerId: string): Promise<DriversCenterScanReport> {
    const dev = this.lastDevicesById.get(deviceId);
    if (!dev) throw new Error('DEVICE_NOT_FOUND: Dispositivo não encontrado na última consulta.');
    const offer = dev.offers.find((o) => o.offerId === offerId);
    if (!offer) throw new Error('OFFER_NOT_FOUND: Oferta não encontrada para o dispositivo.');

    this.db.ignoreDriverVersion({
      deviceInstanceId: dev.instanceId,
      offerId: offer.offerId,
      version: offer.proposedVersion ?? 'manual',
      ignoredAt: Date.now()
    });
    this.logger?.info('drivers-center', `Versão ignorada: ${dev.displayName} / ${offer.offerId}`);
    return this.scan();
  }

  async unignoreOfferVersion(deviceId: string, offerId: string): Promise<DriversCenterScanReport> {
    const dev = this.lastDevicesById.get(deviceId);
    if (!dev) throw new Error('DEVICE_NOT_FOUND: Dispositivo não encontrado na última consulta.');
    this.db.unignoreDriverVersion(dev.instanceId, offerId);
    return this.scan();
  }

  async openOfferUrl(deviceId: string, offerId: string): Promise<{ opened: boolean; url: string }> {
    const dev = this.lastDevicesById.get(deviceId);
    if (!dev) throw new Error('DEVICE_NOT_FOUND: Dispositivo não encontrado na última consulta.');
    const offer = dev.offers.find((o) => o.offerId === offerId);
    if (!offer) throw new Error('OFFER_NOT_FOUND: Oferta não encontrada.');
    await this.adapters.openExternalUrl(offer.sourceUrl);
    return { opened: true, url: offer.sourceUrl };
  }

  requestStopAfterCurrent(): DriverQueueState {
    if (this.queue.running) {
      this.queue = { ...this.queue, stopAfterCurrent: true };
      this.emitChange();
    }
    return this.getQueueState();
  }

  async startQueue(req: DriverQueueStartRequest): Promise<DriverQueueState> {
    if (req.confirmed !== true) {
      throw new Error('CONFIRMATION_REQUIRED: Confirmação explícita obrigatória.');
    }
    if (this.queue.running) {
      throw new Error('DRIVERS_QUEUE_RUNNING: Já existe uma fila de instalação de drivers em andamento.');
    }
    if (!req.selections || req.selections.length === 0) {
      throw new Error('EMPTY_SELECTION: Selecione ao menos uma oferta elegível.');
    }

    const now = Date.now();
    const runId = `drv-${now}-${crypto.randomBytes(3).toString('hex')}`;
    const lockHandle = globalWindowsOpLock.acquire(`drivers-center:${runId}`, 'Instalação de drivers');
    let handoffToLoop = false;
    try {
      const resolvedPairs: Array<{ dev: ResolvedDriverDevice; offer: DriverOffer }> = [];
      for (const sel of req.selections) {
        const dev = this.lastDevicesById.get(sel.deviceId);
        if (!dev) {
          throw new Error(`DEVICE_NOT_RESOLVED: Dispositivo ${sel.deviceId} não está na lista atual.`);
        }
        if (dev.category === 'storage') {
          throw new Error('STORAGE_BLOCKED: Controladores de armazenamento/boot não entram na fila automática.');
        }
        const offer = dev.offers.find((o) => o.offerId === sel.offerId);
        if (!offer) {
          throw new Error(`OFFER_NOT_RESOLVED: Oferta ${sel.offerId} não pertence ao dispositivo.`);
        }
        if (offer.kind === 'firmware') {
          throw new Error('FIRMWARE_BLOCKED: Gravação de firmware não entra na fila automática.');
        }
        if (!offer.selectable) {
          throw new Error(`OFFER_NOT_SELECTABLE: A oferta "${offer.title}" não é elegível para instalação assistida.`);
        }
        resolvedPairs.push({ dev, offer });
      }

      this.queue = {
        runId,
        running: true,
        stopAfterCurrent: false,
        startedAt: now,
        finishedAt: null,
        restorePointMessage: null,
        awaitingRestorePointDecision: false,
        items: resolvedPairs.map(({ dev, offer }) => ({
          deviceId: dev.deviceId,
          instanceId: dev.instanceId,
          deviceName: dev.displayName,
          offerId: offer.offerId,
          offerTitle: offer.title,
          kind: offer.kind,
          delivery: offer.delivery,
          previousVersion: dev.driverVersion,
          previousInf: dev.driverInfName,
          targetVersion: offer.proposedVersion,
          confirmedVersionAfter: null,
          backupExported: false,
          backupPath: null,
          backupDetail: null,
          status: 'queued',
          progressPct: null,
          message: null,
          fallbackManualUrl: null,
          startedAt: null,
          finishedAt: null
        }))
      };
      this.emitChange();

      handoffToLoop = true;
      this.activeRunPromise = this.runQueueLoop(resolvedPairs, req).finally(() => {
        this.activeRunPromise = null;
        lockHandle.release();
      });

      return this.getQueueState();
    } finally {
      if (!handoffToLoop) {
        lockHandle.release();
      }
    }
  }

  private async runQueueLoop(
    pairs: Array<{ dev: ResolvedDriverDevice; offer: DriverOffer }>,
    req: Pick<DriverQueueStartRequest, 'createRestorePoint' | 'continueIfRestorePointFails'>
  ): Promise<void> {
    let stagingDir: string | null = null;
    const runId = this.queue.runId ?? `drv-${Date.now()}`;

    try {
      if (req.createRestorePoint) {
        // Recusa do Windows (`ok: false`) e exceção têm o mesmo efeito: sem ponto, quem decide é o usuário
        const rp = await this.adapters.createRestorePoint().catch((err: unknown) => ({
          ok: false,
          message: `Não foi possível criar o ponto de restauração: ${err instanceof Error ? err.message : String(err)}`
        }));
        const continueWithout = !rp.ok && req.continueIfRestorePointFails === true;
        this.queue = {
          ...this.queue,
          restorePointMessage: continueWithout
            ? `${rp.message} Instalação continuada sem ponto de restauração, por decisão do usuário.`
            : rp.message
        };
        if (!rp.ok && !continueWithout && !this.queue.stopAfterCurrent) {
          this.queue = { ...this.queue, awaitingRestorePointDecision: true };
          for (const item of this.queue.items) {
            item.status = 'not-started';
            item.message = 'Não iniciado: o ponto de restauração não pôde ser criado.';
            item.finishedAt = Date.now();
          }
          return;
        }
        this.emitChange();
      }

      stagingDir = await createRestrictedStagingDir('coreshift-drv', { logger: this.logger });
      for (let idx = 0; idx < pairs.length; idx++) {
        const { dev, offer } = pairs[idx]!;
        const item = this.queue.items[idx]!;

        if (this.queue.stopAfterCurrent) {
          item.status = 'not-started';
          item.message = 'Não iniciado a pedido do usuário (Parar após o item atual).';
          this.emitChange();
          continue;
        }

        item.startedAt = Date.now();
        this.emitChange();
        let sigAudit: string | null = null;

        try {
          if (!offer.downloadUrl || !offer.expectedPublisher) {
            throw new Error('Pacote sem URL oficial ou publicador verificável.');
          }

          // 1. Download oficial em diretório temporário restrito e imprevisível
          item.status = 'downloading';
          item.message = offer.isNetworkDisruptive
            ? 'Baixando pacote oficial antes de alterar adaptador de rede (perda temporária de conexão é esperada durante a instalação)...'
            : 'Baixando pacote oficial verificado...';
          this.emitChange();

          const isInfPackage = offer.delivery === 'assisted-inf';
          if (isInfPackage) {
            const urlPath = new URL(offer.downloadUrl).pathname.toLowerCase();
            if (!urlPath.endsWith('.zip')) {
              item.status = 'failed';
              item.fallbackManualUrl = offer.sourceUrl;
              item.message =
                'Pacote INF requer arquivo completo (.zip) contendo o .inf e o catálogo assinado (.cat). Utilize a página oficial para consulta manual.';
              item.finishedAt = Date.now();
              this.recordHistory(item);
              this.emitChange();
              continue;
            }
          }

          const ext = isInfPackage ? '.zip' : '.exe';
          const localFile = path.join(stagingDir, `${offer.offerId}${ext}`);
          await this.adapters.downloadOfficialFile(offer.downloadUrl, localFile, (pct) => {
            item.progressPct = pct;
            this.emitChange();
          });

          // 2. Validação de hash SHA-256 (sempre calculado e vinculado ao item) + Assinatura Authenticode
          item.status = 'verifying';
          item.message = isInfPackage
            ? 'Validando integridade (SHA-256), extraindo pacote INF e verificando catálogo (.cat)...'
            : 'Validando integridade (SHA-256) e assinatura digital oficial...';
          this.emitChange();

          const verifiedSha256 = (await this.adapters.computeSha256(localFile)).trim().toLowerCase();
          item.verifiedSha256 = verifiedSha256;
          this.emitChange();

          if (offer.expectedSha256 && verifiedSha256 !== offer.expectedSha256.trim().toLowerCase()) {
            item.status = 'failed';
            item.fallbackManualUrl = offer.sourceUrl;
            item.message =
              'Falha na verificação de hash SHA-256 do pacote baixado. Execução bloqueada; utilize a página oficial para consulta manual.';
            item.finishedAt = Date.now();
            this.recordHistory(item);
            this.emitChange();
            continue;
          }

          let resolvedInfPkg: ResolvedInfPackage | null = null;
          let verifiedInfSha: string | null = null;
          let verifiedCatSha: string | null = null;
          let signatureTargetPath = localFile;

          if (isInfPackage) {
            const extractDir = path.join(stagingDir, `pkg-${idx}`);
            const extracted = await extractZipSafely(localFile, extractDir);
            const arch =
              (this.lastReport?.platform.windowsArch ?? (process.arch === 'arm64' ? 'arm64' : 'x64')) === 'arm64'
                ? 'arm64'
                : 'x64';
            resolvedInfPkg = await resolveExtractedInfAndCatalog(extractDir, extracted.files, arch);
            signatureTargetPath = resolvedInfPkg.catPath;
          }

          const hasPinnedSha256Match = Boolean(
            offer.expectedSha256 && verifiedSha256 === offer.expectedSha256.trim().toLowerCase()
          );
          const trustOpts: PackageSignatureTrustOptions = {
            trustMode: offer.signatureTrustMode ?? 'vendor',
            hasPinnedSha256Match,
            infProvider: resolvedInfPkg?.provider ?? null
          };

          const sig = await this.adapters.verifySignature(
            signatureTargetPath,
            offer.expectedPublisher,
            trustOpts
          );
          const appliedTrust: AppliedSignatureTrust =
            sig.appliedTrustType ?? (sig.valid ? 'vendor' : 'rejected');
          item.appliedTrustType = appliedTrust;
          sigAudit = formatSignatureAuditNote({ ...sig, appliedTrustType: appliedTrust });
          if (!sig.valid) {
            item.status = 'failed';
            item.fallbackManualUrl = offer.sourceUrl;
            item.message = isInfPackage
              ? `Assinatura digital do catálogo (${resolvedInfPkg?.catalogFileName ?? '.cat'}) rejeitada (confiança=${appliedTrust}; status: ${sig.status}; publicador esperado: ${offer.expectedPublisher}). ${sig.reason ?? ''} Execução bloqueada; consulte a página oficial.`
              : `Assinatura digital inválida ou publicador divergente (confiança=${appliedTrust}; status: ${sig.status}; publicador esperado: ${offer.expectedPublisher}). Execução bloqueada; consulte a página oficial.`;
            item.finishedAt = Date.now();
            this.recordHistory(item, sigAudit);
            this.emitChange();
            continue;
          }

          if (resolvedInfPkg) {
            verifiedInfSha = (await this.adapters.computeSha256(resolvedInfPkg.infPath)).trim().toLowerCase();
            verifiedCatSha = (await this.adapters.computeSha256(resolvedInfPkg.catPath)).trim().toLowerCase();
          }

          // 3. Registro e exportação do pacote anterior em pasta separada (preservada após limpeza do staging)
          if (offer.kind === 'device-driver') {
            item.status = 'backing-up';
            item.message = 'Registrando driver atual e tentando exportar pacote anterior...';
            this.emitChange();

            if (dev.driverInfName) {
              const backupDir = this.backupManager.resolveBackupTargetDir(runId, dev.deviceId);
              const exp = await this.adapters.exportCurrentDriver(dev.driverInfName, backupDir);
              item.backupExported = exp.exported;
              item.backupPath = exp.backupPath;
              item.backupDetail = exp.detail;
              if (exp.exported && exp.backupPath && this.backupManager.isManagedBackupPath(exp.backupPath)) {
                try {
                  await this.backupManager.recordBackupMetadata(exp.backupPath, {
                    runId,
                    deviceId: dev.deviceId,
                    instanceId: dev.instanceId,
                    deviceName: dev.displayName,
                    infName: dev.driverInfName
                  });
                  this.backupManager.enforceRetention();
                } catch {
                  // Não interrompe a instalação caso a gravação de metadados auxiliares falhe
                }
              }
            } else {
              item.backupExported = false;
              item.backupDetail = 'Nenhum INF anterior associado ao dispositivo; reversão não aplicável.';
            }
            this.emitChange();
          }

          // 4. Revalidação anti-TOCTOU de SHA-256 imediatamente antes de chamar pnputil ou instalador
          const preExecChecks: Array<Promise<{ ok: boolean; actualSha256: string | null }>> = [
            verifySha256BeforeExecution(localFile, verifiedSha256, this.adapters.computeSha256)
          ];
          if (resolvedInfPkg && verifiedInfSha && verifiedCatSha) {
            preExecChecks.push(
              verifySha256BeforeExecution(resolvedInfPkg.infPath, verifiedInfSha, this.adapters.computeSha256),
              verifySha256BeforeExecution(resolvedInfPkg.catPath, verifiedCatSha, this.adapters.computeSha256)
            );
          }
          const preExecResults = await Promise.all(preExecChecks);
          if (preExecResults.some((r) => !r.ok)) {
            item.status = 'failed';
            item.fallbackManualUrl = offer.sourceUrl;
            item.message = `Execução bloqueada: ${FILE_TAMPERED_REASON}. Utilize a página oficial para consulta manual.`;
            item.finishedAt = Date.now();
            this.recordHistory(item, sigAudit);
            this.emitChange();
            continue;
          }

          // 5. Instalação oficial (INF via PnPUtil sem /force, ou EXE/MSI oficial)
          item.status = 'installing';
          item.message =
            offer.delivery === 'assisted-inf'
              ? 'Instalando pacote INF via PnPUtil (o Windows avalia a classificação de compatibilidade)...'
              : 'Executando instalador oficial do fabricante...';
          this.emitChange();

          if (offer.delivery === 'assisted-inf') {
            const res = await this.adapters.installInfDriver(resolvedInfPkg!.infPath);
            if (res.exitCode !== 0 && res.exitCode !== 3010 && !res.keptByWindows) {
              item.status = 'failed';
              item.fallbackManualUrl = offer.sourceUrl;
              item.message = `PnPUtil encerrou com código ${res.exitCode}: ${(res.stderr || res.stdout).slice(0, 220)}`;
            } else if (res.rebootRequired) {
              item.status = 'reboot-required';
              item.message =
                'Pacote instalado no Windows, mas a ativação depende de reinicialização. O CoreShift verificará o driver automaticamente na próxima abertura.';
              this.savePendingReboot(dev, offer);
            } else {
              // 6. Confirma qual driver está efetivamente associado ao dispositivo (Driver Store != driver ativo)
              // A instalação já terminou: sem resposta aqui, o resultado é inconclusivo, e não falha
              const postScan = await this.adapters.scanPnp().catch(() => null);
              const postDev = postScan?.devices.find(
                (d) => d.instanceId.toLowerCase() === dev.instanceId.toLowerCase()
              );
              item.confirmedVersionAfter = postDev?.driverVersion ?? null;

              const cmpAfter =
                postDev?.driverVersion && offer.proposedVersion
                  ? compareVersions(postDev.driverVersion, offer.proposedVersion)
                  : null;

              if (res.keptByWindows || (dev.driverVersion && postDev?.driverVersion === dev.driverVersion)) {
                item.status = 'kept-by-windows';
                item.message = `O Windows manteve o driver atual (${postDev?.driverVersion ?? dev.driverVersion ?? 'atual'}) por ter melhor classificação de compatibilidade. O pacote foi preservado sem forçar substituição.`;
              } else if (!postScan) {
                item.status = 'inconclusive';
                item.message =
                  'Pacote instalado, mas a versão ativa não pôde ser confirmada porque o Windows não respondeu à consulta. Atualize a lista para conferir.';
              } else if (cmpAfter !== null && cmpAfter >= 0) {
                item.status = 'installed';
                item.message = `Driver atualizado e confirmado no dispositivo: ${dev.driverVersion ?? 'anterior'} → ${postDev?.driverVersion}.`;
              } else {
                item.status = 'inconclusive';
                item.message = `PnPUtil concluiu sem erro, mas a versão ativa confirmada (${postDev?.driverVersion ?? 'indisponível'}) não corresponde à esperada (${offer.proposedVersion ?? 'n/d'}).`;
              }
            }
          } else {
            const res = await runInstallerExplainingElevation(() =>
              this.adapters.runOfficialInstaller(localFile, offer.installerArgs)
            );
            if (res.exitCode === 3010 || res.exitCode === 1641) {
              item.status = 'reboot-required';
              item.message = 'Instalador oficial concluído; reinicialização necessária.';
              this.savePendingReboot(dev, offer);
            } else if (res.exitCode === 0) {
              item.status = 'installed';
              item.message = 'Instalador oficial concluído com sucesso.';
            } else {
              item.status = 'failed';
              item.fallbackManualUrl = offer.sourceUrl;
              item.message = `Instalador oficial encerrou com código ${res.exitCode}.`;
            }
          }
        } catch (err) {
          item.status = 'failed';
          item.fallbackManualUrl = offer.sourceUrl;
          item.message = redactPersonalPathsFromError(err instanceof Error ? err.message : String(err));
        }

        item.finishedAt = Date.now();
        this.recordHistory(item, sigAudit);
        this.emitChange();
      }
    } finally {
      if (stagingDir) cleanupStagingDir(stagingDir);
      for (const item of this.queue.items) {
        if (item.status === 'queued') {
          item.status = 'not-started';
          item.message = 'Não iniciado devido a encerramento antecipado da fila.';
          item.finishedAt = Date.now();
        }
      }
      this.queue = { ...this.queue, running: false, finishedAt: Date.now() };
      this.emitChange();
    }
  }

  private savePendingReboot(dev: ResolvedDriverDevice, offer: DriverOffer): void {
    const rec: PendingDriverRebootRecord = {
      id: `drv-reb-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      deviceInstanceId: dev.instanceId,
      deviceName: dev.displayName,
      offerId: offer.offerId,
      expectedVersion: offer.proposedVersion,
      previousVersion: dev.driverVersion,
      previousInf: dev.driverInfName,
      createdAt: Date.now(),
      status: 'pending',
      resolvedAt: null
    };
    this.db.upsertPendingDriverReboot(rec);
  }

  private reconcilePendingReboots(raw: PnpScanRawPayload): void {
    const pending = this.db.listPendingDriverReboots(true);
    for (const p of pending) {
      const current = raw.devices.find(
        (d) => d.instanceId.toLowerCase() === p.deviceInstanceId.toLowerCase()
      );
      if (!current?.driverVersion || !p.expectedVersion) continue;
      const cmp = compareVersions(current.driverVersion, p.expectedVersion);
      if (cmp !== null && cmp >= 0) {
        this.db.upsertPendingDriverReboot({
          ...p,
          status: 'verified',
          resolvedAt: Date.now()
        });
        this.logger?.info(
          'drivers-center',
          `Driver pós-reinicialização confirmado: ${p.deviceName} -> ${current.driverVersion}`
        );
      }
    }
  }

  private recordHistory(item: DriverQueueItemState, sigAudit?: string | null): void {
    const ts = Date.now();
    const auditSuffix = sigAudit ? ` | ${sigAudit}` : '';
    const backupSuffix = item.backupPath ? ` | backup=${item.backupPath}` : '';
    this.logger?.info(
      'drivers-center',
      `${item.deviceName} (deviceId=${item.deviceId}; instanceId=${item.instanceId}; offer=${item.offerId}): ${item.status}${backupSuffix}${auditSuffix}`
    );
    try {
      this.db.recordOperation({
        id: `op-drv-${ts}-${crypto.randomBytes(3).toString('hex')}`,
        ts,
        kind: 'apply',
        optimizationIds: [item.offerId, item.deviceId],
        summary: `Drivers (${item.deviceName} [${item.instanceId}]): ${item.status}${item.message ? ` — ${item.message.slice(0, 180)}` : ''}${backupSuffix}${auditSuffix}`
      });
    } catch {
      // ignore
    }
  }

  private emitChange(): void {
    this.onQueueChanged?.(this.getQueueState());
  }
}
