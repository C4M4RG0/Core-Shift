import crypto from 'node:crypto';
import fs from 'node:fs';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import type { HardwareCollector } from '@core/hardware/collector';
import {
  formatSignatureAuditNote,
  verifyFileAuthenticode
} from '@core/security/authenticode';
import {
  cleanupStagingDir,
  computeFileSha256,
  createRestrictedStagingDir,
  FILE_TAMPERED_REASON,
  verifySha256BeforeExecution
} from '@core/security/verified-staging';
import { runScriptJson } from '@core/security/powershell';
import type { CoreDatabase } from '@core/storage/database';
import type { AppLogger } from '@core/storage/logger';
import type {
  GpuAdapterDriverReport,
  GpuDriversStatusReport,
  GpuInstallJobState,
  GpuSoftwarePresence,
  PendingGpuUpdateRecord
} from '@shared/types/gpu-drivers';
import {
  DefaultOfficialFeedProvider,
  OFFICIAL_GPU_DOWNLOAD_HOSTS,
  resolveGpuAdapterCompatibility,
  type GpuDriverFeedProvider,
  type OfficialPackageDescriptor
} from './compatibility';

export interface SignatureVerificationResult {
  valid: boolean;
  status: string;
  signerSubject: string | null;
  thumbprint?: string | null;
  issuer?: string | null;
  organization?: string | null;
  reason?: string;
}

export interface GpuInstallerAdapters {
  detectSoftware(): Promise<{ amd: GpuSoftwarePresence; nvidia: GpuSoftwarePresence }>;
  downloadOfficialFile(
    url: string,
    destPath: string,
    onProgress?: (pct: number | null) => void
  ): Promise<void>;
  computeSha256?(filePath: string): Promise<string>;
  verifySignature(filePath: string, expectedPublisher: string): Promise<SignatureVerificationResult>;
  runInteractiveInstaller(filePath: string, args: readonly string[]): Promise<{ exitCode: number }>;
  openExternalUrl(url: string): Promise<void>;
  launchLocalApp(exePath: string): Promise<void>;
}

export function isOfficialGpuDownloadUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== 'https:') return false;
    const host = u.hostname.toLowerCase();
    return OFFICIAL_GPU_DOWNLOAD_HOSTS.some((h) => host === h || host.endsWith(`.${h}`));
  } catch {
    return false;
  }
}

export function createDefaultGpuAdapters(
  openExternalUrl: (url: string) => Promise<void>
): GpuInstallerAdapters {
  return {
    async detectSoftware() {
      try {
        return await runScriptJson<{ amd: GpuSoftwarePresence; nvidia: GpuSoftwarePresence }>(
          'gpu-software-detect',
          {},
          15000
        );
      } catch {
        const empty: GpuSoftwarePresence = { installed: false, name: null, version: null, executablePath: null };
        return { amd: { ...empty }, nvidia: { ...empty } };
      }
    },

    async downloadOfficialFile(url, destPath, onProgress) {
      await downloadWithValidatedRedirects(url, destPath, 5, onProgress);
    },

    computeSha256(filePath) {
      return computeFileSha256(filePath);
    },

    async verifySignature(filePath, expectedPublisher) {
      return verifyFileAuthenticode(filePath, expectedPublisher);
    },

    runInteractiveInstaller(filePath, args) {
      return new Promise((resolve, reject) => {
        // Execução interativa sem shell, preservando UAC e escolha do usuário quanto à reinicialização
        const child = spawn(filePath, [...args], { windowsHide: false });
        child.once('error', reject);
        child.once('close', (code) => resolve({ exitCode: code ?? 1 }));
      });
    },

    openExternalUrl,

    async launchLocalApp(exePath) {
      if (!/^[A-Za-z]:\\Program Files\\NVIDIA Corporation\\NVIDIA [Aa]pp\\.*\.exe$/i.test(exePath)) {
        throw new Error('Caminho do NVIDIA App fora do diretório oficial esperado.');
      }
      const child = spawn(exePath, [], { detached: true, stdio: 'ignore', windowsHide: false });
      child.unref();
    }
  };
}

function downloadWithValidatedRedirects(
  url: string,
  destPath: string,
  maxRedirects: number,
  onProgress?: (pct: number | null) => void
): Promise<void> {
  if (!isOfficialGpuDownloadUrl(url)) {
    return Promise.reject(new Error(`DOWNLOAD_HOST_BLOCKED: URL fora da allowlist oficial (${url}).`));
  }

  return new Promise((resolve, reject) => {
    const req = https.get(url, { timeout: 30000 }, (res) => {
      const status = res.statusCode ?? 0;
      if (status >= 300 && status < 400 && res.headers.location) {
        res.resume();
        if (maxRedirects <= 0) {
          reject(new Error('Número máximo de redirecionamentos excedido.'));
          return;
        }
        const nextUrl = new URL(res.headers.location, url).toString();
        if (!isOfficialGpuDownloadUrl(nextUrl)) {
          reject(new Error(`REDIRECT_HOST_BLOCKED: Redirecionamento para domínio não autorizado (${nextUrl}).`));
          return;
        }
        void downloadWithValidatedRedirects(nextUrl, destPath, maxRedirects - 1, onProgress).then(resolve, reject);
        return;
      }

      if (status !== 200) {
        res.resume();
        reject(new Error(`Servidor oficial retornou HTTP ${status}.`));
        return;
      }

      const totalBytes = Number(res.headers['content-length'] ?? 0);
      let received = 0;
      const out = fs.createWriteStream(destPath);
      res.on('data', (chunk: Buffer) => {
        received += chunk.length;
        if (totalBytes > 0) {
          onProgress?.(Math.min(100, Math.round((received / totalBytes) * 100)));
        }
      });
      res.pipe(out);
      out.on('finish', () => {
        out.close(() => resolve());
      });
      out.on('error', (err) => {
        out.close();
        reject(err);
      });
    });
    req.on('error', reject);
    req.on('timeout', () => {
      req.destroy(new Error('Tempo limite excedido ao baixar o instalador oficial.'));
    });
  });
}

export class GpuDriversService {
  private lastReports = new Map<string, GpuAdapterDriverReport>();
  private lastPackages = new Map<string, OfficialPackageDescriptor>();
  private activeJobPromise: Promise<void> | null = null;
  private job: GpuInstallJobState = {
    jobId: null,
    gpuId: null,
    offerId: null,
    gpuName: null,
    offerTitle: null,
    status: 'idle',
    progressPct: null,
    message: null,
    startedAt: null,
    finishedAt: null,
    officialFallbackUrl: null
  };

  constructor(
    private readonly hardware: Pick<HardwareCollector, 'getSystemInfo'>,
    private readonly db: CoreDatabase,
    private readonly adapters: GpuInstallerAdapters,
    private readonly feedProvider: GpuDriverFeedProvider = new DefaultOfficialFeedProvider(),
    private readonly logger?: AppLogger,
    private readonly onJobChanged?: (state: GpuInstallJobState) => void
  ) {}

  getJobState(): GpuInstallJobState {
    return { ...this.job };
  }

  async waitForIdle(): Promise<void> {
    if (this.activeJobPromise) {
      await this.activeJobPromise;
    }
  }

  async getStatus(forceRefresh = false): Promise<GpuDriversStatusReport> {
    const [sysInfo, softwareByVendor] = await Promise.all([
      this.hardware.getSystemInfo(forceRefresh),
      this.adapters.detectSoftware()
    ]);

    const gpus: GpuAdapterDriverReport[] = [];
    this.lastReports.clear();
    this.lastPackages.clear();

    for (let i = 0; i < sysInfo.gpus.length; i++) {
      const gpu = sysInfo.gpus[i]!;
      const { report, resolvedPackages } = await resolveGpuAdapterCompatibility({
        gpu,
        index: i,
        os: sysInfo.os,
        board: sysInfo.board,
        allGpus: sysInfo.gpus,
        softwareByVendor,
        feedProvider: this.feedProvider
      });
      gpus.push(report);
      this.lastReports.set(report.gpuId, report);
      for (const [offerId, pkg] of resolvedPackages.entries()) {
        this.lastPackages.set(`${report.gpuId}::${offerId}`, pkg);
      }
    }

    // Reconcilia atualizações pendentes de reinicialização
    const pendingUpdates = this.reconcilePendingUpdates(gpus);

    const osSummary = [
      sysInfo.os.isWindows11 ? 'Windows 11' : 'Windows 10',
      sysInfo.os.displayVersion,
      sysInfo.os.build ? `Build ${sysInfo.os.build}` : null,
      sysInfo.os.architecture
    ]
      .filter(Boolean)
      .join(' • ');

    return {
      checkedAt: Date.now(),
      osSummary,
      isHybridSystem: sysInfo.gpus.length > 1,
      gpus,
      pendingUpdates
    };
  }

  async startOffer(gpuId: string, offerId: string, confirmed: boolean): Promise<GpuInstallJobState> {
    if (confirmed !== true) {
      throw new Error('CONFIRMATION_REQUIRED: Confirmação explícita obrigatória antes de prosseguir.');
    }
    if (this.job.status === 'downloading' || this.job.status === 'verifying' || this.job.status === 'installer-opened') {
      throw new Error('INSTALL_ALREADY_RUNNING: Já existe uma instalação de driver de vídeo em andamento.');
    }

    if (!this.lastReports.has(gpuId)) {
      await this.getStatus(false);
    }

    const gpuReport = this.lastReports.get(gpuId);
    if (!gpuReport) {
      throw new Error(`GPU_NOT_FOUND: Adaptador "${gpuId}" não encontrado no inventário atual.`);
    }

    const offer = gpuReport.offers.find((o) => o.offerId === offerId);
    if (!offer) {
      throw new Error(`OFFER_NOT_FOUND: Oferta "${offerId}" não disponível para esta GPU.`);
    }

    // Ação: abrir NVIDIA App instalado localmente
    if (offer.kind === 'open-nvidia-app') {
      if (!gpuReport.software.executablePath) {
        throw new Error('Executável do NVIDIA App não encontrado localmente.');
      }
      await this.adapters.launchLocalApp(gpuReport.software.executablePath);
      this.logger?.info('gpu-drivers', `NVIDIA App aberto pelo usuário para ${gpuReport.name}`);
      return this.getJobState();
    }

    // Ação manual: abrir página oficial no navegador
    const pkg = this.lastPackages.get(`${gpuId}::${offerId}`);
    if (offer.kind === 'open-official-page' || !pkg?.downloadUrl) {
      await this.adapters.openExternalUrl(offer.officialPageUrl);
      this.logger?.info('gpu-drivers', `Página oficial aberta para ${gpuReport.name}: ${offer.officialPageUrl}`);
      return this.getJobState();
    }

    // Fluxo assistido com download validado + Authenticode + execução interativa
    const jobId = `gpudrv-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
    this.job = {
      jobId,
      gpuId,
      offerId,
      gpuName: gpuReport.name,
      offerTitle: offer.title,
      status: 'downloading',
      progressPct: null,
      message: `Baixando instalador oficial de ${pkg.sourceLabel}...`,
      startedAt: Date.now(),
      finishedAt: null,
      officialFallbackUrl: offer.officialPageUrl
    };
    this.emitJob();

    this.activeJobPromise = this.executeAssistedInstall(gpuReport, pkg).finally(() => {
      this.activeJobPromise = null;
    });

    return this.getJobState();
  }

  private async executeAssistedInstall(
    gpuReport: GpuAdapterDriverReport,
    pkg: OfficialPackageDescriptor
  ): Promise<void> {
    let stagingDir: string | null = null;
    let sigAudit: string | null = null;

    try {
      stagingDir = await createRestrictedStagingDir('coreshift-gpu');
      const tempFile = path.join(stagingDir, 'installer.exe');
      const computeSha = this.adapters.computeSha256
        ? (p: string) => this.adapters.computeSha256!(p)
        : computeFileSha256;

      // 1. Download oficial validado
      if (!pkg.downloadUrl || !isOfficialGpuDownloadUrl(pkg.downloadUrl)) {
        throw new Error('URL de download fora da allowlist oficial.');
      }
      await this.adapters.downloadOfficialFile(pkg.downloadUrl, tempFile, (pct) => {
        if (this.job.status === 'downloading') {
          this.job = { ...this.job, progressPct: pct };
          this.emitJob();
        }
      });

      // 2. Verificação de integridade (SHA-256 sempre calculado + Authenticode + publicador esperado)
      this.job = {
        ...this.job,
        status: 'verifying',
        progressPct: null,
        message: 'Verificando assinatura digital Authenticode e integridade do instalador...'
      };
      this.emitJob();

      const verifiedSha256 = (await computeSha(tempFile)).trim().toLowerCase();
      this.job = { ...this.job, verifiedSha256 };
      this.emitJob();

      if (pkg.expectedSha256 && verifiedSha256 !== pkg.expectedSha256.trim().toLowerCase()) {
        throw new Error(
          'SHA256_MISMATCH: Hash SHA-256 divergente do publicado pelo fabricante. Use a página oficial.'
        );
      }

      const sig = await this.adapters.verifySignature(tempFile, pkg.expectedPublisher);
      sigAudit = formatSignatureAuditNote(sig);
      if (!sig.valid) {
        throw new Error(
          `SIGNATURE_INVALID: Assinatura Authenticode inválida ou publicador divergente (status=${sig.status}, assinante=${sig.signerSubject ?? 'nenhum'}). Use a página oficial.`
        );
      }

      // 3. Revalidação anti-TOCTOU de SHA-256 imediatamente antes de executar o instalador
      const preExecCheck = await verifySha256BeforeExecution(tempFile, verifiedSha256, computeSha);
      if (!preExecCheck.ok) {
        throw new Error(
          `FILE_TAMPERED: Execução bloqueada (${FILE_TAMPERED_REASON}). Use a página oficial.`
        );
      }

      // 4. Execução interativa do instalador oficial
      this.job = {
        ...this.job,
        status: 'installer-opened',
        message: 'Instalador oficial aberto. Conclua o assistente do fabricante (respeitando UAC e reinicialização).'
      };
      this.emitJob();

      const execRes = await this.adapters.runInteractiveInstaller(tempFile, pkg.installerArgs);

      // 4. Pós-verificação (ou registro de reinicialização necessária)
      const rebootCodes = new Set([3010, 1641]);
      if (rebootCodes.has(execRes.exitCode)) {
        const pending: PendingGpuUpdateRecord = {
          id: `gpupend-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
          gpuId: gpuReport.gpuId,
          gpuName: gpuReport.name,
          vendor: gpuReport.vendor,
          expectedDriverVersion: pkg.packageType !== 'software-only' ? pkg.version : null,
          expectedAppName: pkg.packageType !== 'driver-only' ? pkg.title : null,
          previousDriverVersion: gpuReport.installedDriverCommercial ?? gpuReport.installedDriverVersion,
          createdAt: Date.now(),
          status: 'pending-reboot',
          resolvedAt: null
        };
        this.db.upsertPendingGpuUpdate(pending);
        this.job = {
          ...this.job,
          status: 'reboot-required',
          message:
            'Reinicialização necessária para concluir a atualização. O CoreShift verificará automaticamente a nova versão na próxima abertura.',
          finishedAt: Date.now()
        };
        this.recordHistory(gpuReport, pkg, 'reboot-required', this.job.message ?? '', sigAudit);
        this.emitJob();
        return;
      }

      // Reconsulta estado real após fechamento do instalador
      const after = await this.getStatus(true);
      const updatedGpu = after.gpus.find((g) => g.gpuId === gpuReport.gpuId);

      const driverUpdated = Boolean(
        updatedGpu &&
          ((pkg.version && updatedGpu.installedDriverCommercial === pkg.version) ||
            (updatedGpu.installedDriverVersion &&
              updatedGpu.installedDriverVersion !== gpuReport.installedDriverVersion))
      );
      const appInstalled = Boolean(
        pkg.packageType === 'software-only' && updatedGpu?.software.installed
      );

      if (execRes.exitCode === 0 && (driverUpdated || appInstalled)) {
        this.job = {
          ...this.job,
          status: 'confirmed',
          message: `Atualização confirmada para ${gpuReport.name}.`,
          finishedAt: Date.now()
        };
        this.recordHistory(gpuReport, pkg, 'confirmed', this.job.message ?? '', sigAudit);
      } else if (execRes.exitCode === 0) {
        this.job = {
          ...this.job,
          status: 'inconclusive',
          message:
            'O instalador encerrou com código 0, mas a nova versão ainda não foi detectada. Caso tenha optado por reiniciar depois, reabra o CoreShift após reiniciar.',
          finishedAt: Date.now()
        };
        this.recordHistory(gpuReport, pkg, 'inconclusive', this.job.message ?? '', sigAudit);
      } else {
        this.job = {
          ...this.job,
          status: 'failed',
          message: `O instalador encerrou com código ${execRes.exitCode}. Você pode consultar a página oficial manualmente.`,
          finishedAt: Date.now()
        };
        this.recordHistory(gpuReport, pkg, 'failed', this.job.message ?? '', sigAudit);
      }
      this.emitJob();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.job = {
        ...this.job,
        status: 'failed',
        progressPct: null,
        message: msg,
        finishedAt: Date.now()
      };
      this.recordHistory(gpuReport, pkg, 'failed', msg, sigAudit);
      this.emitJob();
    } finally {
      cleanupStagingDir(stagingDir);
    }
  }

  private reconcilePendingUpdates(gpus: readonly GpuAdapterDriverReport[]): PendingGpuUpdateRecord[] {
    const records = this.db.listPendingGpuUpdates(20);
    const updated: PendingGpuUpdateRecord[] = [];

    for (const rec of records) {
      if (rec.status !== 'pending-reboot') {
        updated.push(rec);
        continue;
      }
      const gpu = gpus.find((g) => g.gpuId === rec.gpuId || g.name === rec.gpuName);
      if (!gpu) {
        updated.push(rec);
        continue;
      }

      const currentVer = gpu.installedDriverCommercial ?? gpu.installedDriverVersion;
      const versionChanged =
        Boolean(currentVer && rec.previousDriverVersion && currentVer !== rec.previousDriverVersion) ||
        Boolean(rec.expectedDriverVersion && currentVer === rec.expectedDriverVersion);
      const appConfirmed = Boolean(rec.expectedAppName && gpu.software.installed);

      if (versionChanged || appConfirmed) {
        const resolved: PendingGpuUpdateRecord = {
          ...rec,
          status: 'confirmed',
          resolvedAt: Date.now()
        };
        this.db.upsertPendingGpuUpdate(resolved);
        this.db.recordOperation({
          id: `op-gpureb-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
          ts: Date.now(),
          kind: 'apply',
          optimizationIds: [rec.gpuId],
          summary: `Driver de vídeo confirmado após reinicialização: ${rec.gpuName} (${currentVer ?? 'detectado'})`
        });
        updated.push(resolved);
      } else {
        updated.push(rec);
      }
    }

    return updated;
  }

  private recordHistory(
    gpu: GpuAdapterDriverReport,
    pkg: OfficialPackageDescriptor,
    result: string,
    message: string,
    sigAudit?: string | null
  ): void {
    const auditSuffix = sigAudit ? ` | ${sigAudit}` : '';
    this.logger?.info('gpu-drivers', `${gpu.name} [${pkg.title}]: ${result} — ${message}${auditSuffix}`);
    try {
      this.db.recordOperation({
        id: `op-gpudrv-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
        ts: Date.now(),
        kind: 'apply',
        optimizationIds: [gpu.gpuId, pkg.offerId],
        summary: `Driver de vídeo (${gpu.name}): ${pkg.title} [${pkg.sourceLabel}] — ${result}${auditSuffix}`
      });
    } catch {
      // ignore
    }
  }

  private emitJob(): void {
    this.onJobChanged?.(this.getJobState());
  }
}
