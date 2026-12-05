import crypto from 'node:crypto';
import type { HardwareCollector } from '@core/hardware/collector';
import type { NetworkService } from '@core/network/network-service';
import { runBinary, type AllowedBinary, type ExecResult } from '@core/security/exec';
import type { CoreDatabase } from '@core/storage/database';
import type { AppLogger } from '@core/storage/logger';
import type { CleanupManager } from '@core/windows-mgmt/cleanup-manager';
import type { CleanupExecutionPlanPreview } from '@shared/types/management';
import type {
  MaintenanceEnvironmentInfo,
  MaintenanceOpId,
  MaintenanceOpResult,
  MaintenanceQueueState,
  MaintenanceRunRequest,
  RestorePointResult,
  TempScopeId,
  TempScopePreview
} from '@shared/types/maintenance';

const OP_TITLES: Record<MaintenanceOpId, string> = {
  'dism-restore': 'Reparar imagem do Windows (DISM /RestoreHealth)',
  'sfc-scan': 'Reparar arquivos do sistema (sfc /scannow)',
  'chkdsk-scan': 'Verificar integridade do disco (chkdsk /scan)',
  'chkdsk-fix': 'Reparar erros do disco (chkdsk /f)',
  'flush-dns': 'Limpar cache DNS (ipconfig /flushdns)',
  'clean-temp': 'Limpar arquivos temporários'
};

/** Ordem canônica segura: DISM sempre antes do SFC. */
const CANONICAL_ORDER: readonly MaintenanceOpId[] = [
  'dism-restore',
  'sfc-scan',
  'chkdsk-scan',
  'chkdsk-fix',
  'flush-dns',
  'clean-temp'
];

export interface MaintenanceExecutor {
  runCommand(binary: AllowedBinary, args: readonly string[], timeoutMs?: number): Promise<ExecResult>;
  createRestorePoint(): Promise<RestorePointResult>;
}

export function createDefaultMaintenanceExecutor(): MaintenanceExecutor {
  return {
    runCommand(binary, args, timeoutMs = 120000) {
      return runBinary(binary, args, { timeoutMs });
    },
    async createRestorePoint(): Promise<RestorePointResult> {
      const res = await runBinary(
        'powershell',
        [
          '-NoLogo',
          '-NoProfile',
          '-NonInteractive',
          '-Command',
          "try { Checkpoint-Computer -Description 'CoreShift Manutencao' -RestorePointType 'MODIFY_SETTINGS' -ErrorAction Stop; Write-Output 'CREATED' } catch { Write-Error $_.Exception.Message; exit 1 }"
        ],
        { timeoutMs: 60000 }
      );
      const text = sanitizeOutput(`${res.stdout}\n${res.stderr}`);
      if (res.exitCode === 0 && /CREATED/i.test(text)) {
        return {
          status: 'created',
          message: 'Ponto de restauração criado com sucesso. (Nota: pontos de restauração não recuperam arquivos temporários excluídos.)'
        };
      }
      if (/1440|24\s*h|already been created|j[aá]\s+foi\s+criado/i.test(text)) {
        return {
          status: 'recent-exists',
          message: 'Já existe um ponto de restauração recente criado nas últimas 24 horas pelo Windows.'
        };
      }
      if (/disabled|desabilitad|desativad|system protection|prote[çc][ãa]o do sistema|access is denied|acesso negado|administrad/i.test(text)) {
        return {
          status: 'unavailable',
          message:
            'A Proteção do Sistema está desativada ou exige execução como Administrador. Nenhum ponto foi criado.'
        };
      }
      return {
        status: 'failed',
        message: `Não foi possível criar o ponto de restauração: ${text.slice(0, 220) || `código ${res.exitCode}`}`
      };
    }
  };
}

export function detectWindowsSystemDrive(): { drive: string; valid: boolean } {
  const raw = (process.env.SystemDrive || 'C:').trim().toUpperCase();
  const valid = /^[A-Z]:$/.test(raw);
  return { drive: valid ? raw : 'C:', valid };
}

export function sanitizeOutput(raw: string): string {
  const cleaned = raw
    .replace(/\0/g, '')
    .replace(/\r\n/g, '\n')
    .replace(/[A-Za-z]:\\Users\\[^\\\s]+/gi, 'C:\\Users\\[USUARIO]')
    .trim();
  return cleaned;
}

export class SystemMaintenanceService {
  private queue: MaintenanceQueueState = {
    runId: null,
    running: false,
    stopAfterCurrent: false,
    startedAt: null,
    finishedAt: null,
    restorePoint: { status: 'not-requested', message: '' },
    items: []
  };
  private activeRunPromise: Promise<void> | null = null;
  private lastTempPreview = new Map<TempScopeId, TempScopePreview>();
  private lastTempScanId: string | null = null;

  constructor(
    private readonly hardware: Pick<HardwareCollector, 'getSystemInfo'>,
    private readonly network: Pick<NetworkService, 'flushDns'>,
    private readonly cleanup: Pick<CleanupManager, 'scan' | 'preparePlan' | 'executePlan' | 'getPlanPreview'>,
    private readonly db: CoreDatabase,
    private readonly executor: MaintenanceExecutor = createDefaultMaintenanceExecutor(),
    private readonly logger?: AppLogger,
    private readonly onQueueChanged?: (state: MaintenanceQueueState) => void
  ) {}

  getQueueState(): MaintenanceQueueState {
    return {
      ...this.queue,
      restorePoint: { ...this.queue.restorePoint },
      items: this.queue.items.map((i) => ({ ...i }))
    };
  }

  async waitForIdle(): Promise<void> {
    if (this.activeRunPromise) {
      await this.activeRunPromise;
    }
  }

  async getEnvironmentInfo(): Promise<MaintenanceEnvironmentInfo> {
    const [sysInfo, cleanupScan] = await Promise.all([
      this.hardware.getSystemInfo(false),
      this.cleanup.scan()
    ]);

    const sysDrive = detectWindowsSystemDrive();
    const vol = sysInfo.volumes.find(
      (v) => v.letter.toUpperCase() === sysDrive.drive || `${v.letter.toUpperCase()}:` === sysDrive.drive
    );

    const scopes: TempScopePreview[] = [];
    this.lastTempPreview.clear();
    this.lastTempScanId = cleanupScan.scanId;

    for (const scope of ['user-temp', 'windows-temp'] as const) {
      const cat = cleanupScan.categories.find((c) => c.id === scope);
      const preview: TempScopePreview = {
        scope,
        label: cat?.name ?? (scope === 'user-temp' ? 'Temporários do usuário (%TEMP%)' : 'Temporários do sistema (%SystemRoot%\\Temp)'),
        path: cat?.location ?? 'Não disponível',
        requiresAdmin: scope === 'windows-temp',
        accessible: Boolean(cat?.accessible),
        fileCount: cat?.fileCount ?? 0,
        estimatedBytes: cat?.reclaimableBytes ?? 0,
        sampleFiles: cat?.sampleFiles ?? [],
        error: cat?.error ?? null
      };
      scopes.push(preview);
      this.lastTempPreview.set(scope, preview);
    }

    return {
      checkedAt: Date.now(),
      systemDrive: sysDrive.drive,
      systemDriveValid: sysDrive.valid,
      systemDriveFileSystem: vol?.fileSystem ?? null,
      userIsAdmin: Boolean(sysInfo.os.userIsAdmin),
      tempScanId: cleanupScan.scanId,
      tempScopes: scopes
    };
  }

  /**
   * Congela um plano imutável de limpeza de temporários a partir da prévia atual (sem excluir nada).
   */
  async prepareTempCleanupPlan(
    tempScopes: readonly TempScopeId[],
    scanId?: string
  ): Promise<CleanupExecutionPlanPreview> {
    const uniqueScopes = Array.from(new Set(tempScopes));
    if (uniqueScopes.length === 0) {
      throw new Error('TEMP_SCOPE_REQUIRED: Selecione ao menos um escopo de temporários (%TEMP% ou %SystemRoot%\\Temp).');
    }
    return this.cleanup.preparePlan({
      scanId: scanId ?? this.lastTempScanId ?? undefined,
      categories: uniqueScopes
    });
  }

  async startMaintenance(req: MaintenanceRunRequest): Promise<MaintenanceQueueState> {
    if (req.confirmed !== true) {
      throw new Error('CONFIRMATION_REQUIRED: Confirmação explícita obrigatória.');
    }
    if (this.queue.running) {
      throw new Error('MAINTENANCE_ALREADY_RUNNING: Já existe uma fila de manutenção em andamento.');
    }
    if (!Array.isArray(req.operations) || req.operations.length === 0) {
      throw new Error('EMPTY_SELECTION: Selecione ao menos uma operação de manutenção.');
    }

    const opSet = new Set(req.operations);
    if (opSet.has('clean-temp')) {
      if (!req.confirmTempCleanup) {
        throw new Error('TEMP_CONFIRMATION_REQUIRED: Confirmação específica obrigatória para limpar temporários.');
      }
      if (!req.tempScopes || req.tempScopes.length === 0) {
        throw new Error('TEMP_SCOPE_REQUIRED: Selecione ao menos um escopo de temporários (%TEMP% ou %SystemRoot%\\Temp).');
      }
      if (!req.tempPlanId) {
        throw new Error(
          'TEMP_PLAN_REQUIRED: Prepare e confirme o plano imutável de prévia de temporários antes de executar.'
        );
      }
      const pendingPlan = this.cleanup.getPlanPreview(req.tempPlanId);
      if (!pendingPlan) {
        throw new Error(
          'TEMP_PLAN_INVALID: O plano de limpeza de temporários não foi encontrado ou já foi utilizado. Gere uma nova prévia.'
        );
      }
      const reqScopeSet = new Set(req.tempScopes);
      const planScopeSet = new Set(pendingPlan.categories);
      const scopesMatch =
        reqScopeSet.size === planScopeSet.size &&
        Array.from(reqScopeSet).every((s) => planScopeSet.has(s));
      if (!scopesMatch) {
        throw new Error(
          'TEMP_PLAN_MISMATCH: Os escopos selecionados diferem do plano de prévia congelado. Gere uma nova prévia.'
        );
      }
    }
    if (opSet.has('chkdsk-fix') && !req.confirmChkdskFix) {
      throw new Error('CHKDSK_CONFIRMATION_REQUIRED: Confirmação específica obrigatória para reparar ou agendar CHKDSK /f.');
    }

    // Ordenação canônica garantindo DISM antes do SFC
    const orderedOps = CANONICAL_ORDER.filter((id) => opSet.has(id));

    // Cria ponto de restauração antes de iniciar, se solicitado
    let restorePoint: RestorePointResult = { status: 'not-requested', message: '' };
    if (req.createRestorePoint) {
      restorePoint = await this.executor.createRestorePoint();
      if (
        (restorePoint.status === 'failed' || restorePoint.status === 'unavailable') &&
        !req.continueIfRestorePointFails
      ) {
        this.queue = {
          runId: `maint-rp-${Date.now()}`,
          running: false,
          stopAfterCurrent: false,
          startedAt: Date.now(),
          finishedAt: Date.now(),
          restorePoint,
          items: orderedOps.map((id) => ({
            id,
            title: OP_TITLES[id],
            status: 'not-started',
            progressPct: null,
            startedAt: null,
            finishedAt: null,
            durationMs: null,
            exitCode: null,
            summary: 'Aguardando decisão após falha/indisponibilidade do ponto de restauração.',
            outputExcerpt: null,
            error: null
          }))
        };
        this.emitChange();
        return this.getQueueState();
      }
    }

    const now = Date.now();
    this.queue = {
      runId: `maint-${now}-${crypto.randomBytes(3).toString('hex')}`,
      running: true,
      stopAfterCurrent: false,
      startedAt: now,
      finishedAt: null,
      restorePoint,
      items: orderedOps.map((id) => ({
        id,
        title: OP_TITLES[id],
        status: 'queued',
        progressPct: null,
        startedAt: null,
        finishedAt: null,
        durationMs: null,
        exitCode: null,
        summary: 'Na fila.',
        outputExcerpt: null,
        error: null
      }))
    };
    this.emitChange();

    this.activeRunPromise = this.processQueue(req).finally(() => {
      this.activeRunPromise = null;
    });

    return this.getQueueState();
  }

  requestStopAfterCurrent(): MaintenanceQueueState {
    if (!this.queue.running) return this.getQueueState();
    this.queue = { ...this.queue, stopAfterCurrent: true };
    this.logger?.info('maintenance', 'Usuário solicitou parar manutenção após a operação atual.');
    this.emitChange();
    return this.getQueueState();
  }

  exportLogText(): string {
    const lines: string[] = [
      'CoreShift — Relatório de Manutenção do Sistema',
      `Execução: ${this.queue.runId ?? 'nenhuma'}`,
      `Início: ${this.queue.startedAt ? new Date(this.queue.startedAt).toISOString() : 'N/A'}`,
      `Ponto de restauração: ${this.queue.restorePoint.status}${this.queue.restorePoint.message ? ` — ${this.queue.restorePoint.message}` : ''}`,
      ''
    ];
    for (const item of this.queue.items) {
      lines.push(`[${item.status.toUpperCase()}] ${item.title}`);
      if (item.durationMs !== null) lines.push(`  Duração: ${item.durationMs} ms | Código: ${item.exitCode ?? 'N/A'}`);
      if (item.summary) lines.push(`  Resumo: ${item.summary}`);
      if (item.error) lines.push(`  Erro: ${item.error}`);
      if (item.outputExcerpt) lines.push(`  Saída:\n${item.outputExcerpt.slice(0, 1500)}`);
      lines.push('');
    }
    return sanitizeOutput(lines.join('\n'));
  }

  private async processQueue(req: MaintenanceRunRequest): Promise<void> {
    const { drive } = detectWindowsSystemDrive();
    let dismFailed = false;

    for (const item of this.queue.items) {
      if (this.queue.stopAfterCurrent) {
        item.status = 'not-started';
        item.summary = 'Não iniciado (manutenção interrompida a pedido do usuário).';
        item.finishedAt = Date.now();
        this.emitChange();
        continue;
      }

      // Se DISM falhou, deixa SFC pendente de decisão individual do usuário
      if (item.id === 'sfc-scan' && dismFailed) {
        item.status = 'awaiting-decision';
        item.summary =
          'Pendente de decisão: o DISM /RestoreHealth falhou anteriormente. Você pode executar o sfc /scannow individualmente se desejar.';
        item.finishedAt = Date.now();
        this.recordHistory(item);
        this.emitChange();
        continue;
      }

      item.startedAt = Date.now();
      item.status = 'running';
      item.summary = 'Executando...';
      this.emitChange();

      try {
        if (item.id === 'dism-restore') {
          const res = await this.executor.runCommand('dism', ['/Online', '/Cleanup-Image', '/RestoreHealth'], 120000);
          const out = sanitizeOutput(`${res.stdout}\n${res.stderr}`);
          item.exitCode = res.exitCode;
          item.outputExcerpt = out.slice(0, 4000);
          const needsAdmin = res.exitCode === 740 || /740|elevad|administrad|administrator/i.test(out);
          const needsSource = /0x800f081f|source files could not be found|arquivos de origem n[ãa]o foram encontrados/i.test(out);
          if (res.exitCode === 0 && !needsAdmin) {
            item.status = 'success';
            item.summary = 'Repositório de componentes reparado com sucesso.';
          } else {
            dismFailed = true;
            item.status = 'failed';
            item.error = needsAdmin
              ? 'Exige execução como Administrador.'
              : needsSource
                ? 'O Windows precisa de uma fonte de reparação (imagem WIM/ESD ou Windows Update acessível — erro 0x800f081f).'
                : `DISM encerrou com código ${res.exitCode}.`;
            item.summary = item.error;
          }
        } else if (item.id === 'sfc-scan') {
          const res = await this.executor.runCommand('sfc', ['/scannow'], 120000);
          const out = sanitizeOutput(`${res.stdout}\n${res.stderr}`);
          item.exitCode = res.exitCode;
          item.outputExcerpt = out.slice(0, 4000);
          const needsAdmin = res.exitCode === 740 || /administrad|administrator|elevad/i.test(out);
          if (res.exitCode === 0 && !needsAdmin) {
            if (/reboot|reinici/i.test(out)) {
              item.status = 'reboot-required';
              item.summary = 'Reparo concluído; reinicialização necessária para finalizar alterações.';
            } else {
              item.status = 'success';
              item.summary = 'Verificação e reparo de arquivos protegidos concluídos.';
            }
          } else {
            item.status = 'failed';
            item.error = needsAdmin ? 'Exige execução como Administrador.' : `SFC encerrou com código ${res.exitCode}.`;
            item.summary = item.error;
          }
        } else if (item.id === 'chkdsk-scan') {
          const res = await this.executor.runCommand('chkdsk', [drive, '/scan'], 120000);
          const out = sanitizeOutput(`${res.stdout}\n${res.stderr}`);
          item.exitCode = res.exitCode;
          item.outputExcerpt = out.slice(0, 4000);
          const needsAdmin = /acesso negado|access denied|privil[eé]gios suficientes|sufficient privileges/i.test(out);
          if (needsAdmin) {
            item.status = 'failed';
            item.error = 'Exige execução como Administrador para verificar o volume.';
            item.summary = item.error;
          } else if (res.exitCode === 0) {
            item.status = 'success';
            item.summary = /nenhum problema|no problems|found no problems/i.test(out)
              ? `Varredura online em ${drive} concluída sem erros.`
              : `Varredura online em ${drive} concluída. Revise a saída detalhada.`;
          } else if (/chkdsk\s+\/spotfix|chkdsk\s+\/f|repar/i.test(out)) {
            item.status = 'inconclusive';
            item.summary = `A varredura em ${drive} encontrou indícios que podem exigir reparação offline (chkdsk ${drive} /f).`;
          } else {
            item.status = 'failed';
            item.error = `chkdsk /scan retornou código ${res.exitCode}.`;
            item.summary = item.error;
          }
        } else if (item.id === 'chkdsk-fix') {
          const res = await this.executor.runCommand('chkdsk', [drive, '/f'], 60000);
          const out = sanitizeOutput(`${res.stdout}\n${res.stderr}`);
          item.exitCode = res.exitCode;
          item.outputExcerpt = out.slice(0, 4000);
          const needsAdmin = /acesso negado|access denied|privil[eé]gios suficientes|sufficient privileges/i.test(out);
          const scheduled = /pr[oó]xima vez que o sistema for reiniciado|next time the system restarts|agendad|scheduled/i.test(out);
          const volumeInUsePrompt = /deseja agendar|would you like to schedule|\(S\/N\)|\(Y\/N\)/i.test(out);

          if (needsAdmin) {
            item.status = 'failed';
            item.error = 'Exige execução como Administrador.';
            item.summary = item.error;
          } else if (scheduled) {
            item.status = 'scheduled-reboot';
            item.summary = `Reparação do volume ${drive} agendada para a próxima reinicialização do Windows. Reinicie manualmente quando desejar.`;
          } else if (volumeInUsePrompt) {
            // Não responde automaticamente a prompts localizados ambíguos — encaminha ao fluxo nativo
            item.status = 'inconclusive';
            item.summary = `O volume ${drive} está em uso pelo Windows e requer confirmação interativa no prompt nativo (execute "chkdsk ${drive} /f" em um terminal elevado para agendar no próximo boot).`;
          } else if (res.exitCode === 0) {
            item.status = 'success';
            item.summary = `Reparação do volume ${drive} concluída com sucesso.`;
          } else {
            item.status = 'failed';
            item.error = `chkdsk /f encerrou com código ${res.exitCode}.`;
            item.summary = item.error;
          }
        } else if (item.id === 'flush-dns') {
          const dnsRes = await this.network.flushDns();
          item.exitCode = dnsRes.ok ? 0 : 1;
          item.outputExcerpt = sanitizeOutput(dnsRes.message);
          item.status = dnsRes.ok ? 'success' : 'failed';
          item.summary = dnsRes.message;
          if (!dnsRes.ok) item.error = dnsRes.message;
        } else if (item.id === 'clean-temp') {
          const planId = req.tempPlanId;
          if (!planId) {
            throw new Error(
              'TEMP_PLAN_REQUIRED: Plano imutável de prévia ausente para limpeza de temporários.'
            );
          }
          const planPreview = this.cleanup.getPlanPreview(planId);
          const estimatedBytes =
            planPreview?.totalBytes ??
            req.tempScopes.reduce(
              (acc, s) => acc + (this.lastTempPreview.get(s)?.estimatedBytes ?? 0),
              0
            );
          const rep = await this.cleanup.executePlan(planId, true);
          item.exitCode = rep.errors.length === 0 ? 0 : 1;
          item.cleanupMetrics = {
            estimatedBytes,
            removedBytes: rep.reclaimedBytes,
            removedFiles: rep.deletedFiles,
            skippedFiles: rep.skippedFiles
          };
          item.status = rep.errors.length === 0 ? 'success' : 'inconclusive';
          item.summary = `${rep.deletedFiles} arquivo(s) removidos (${rep.reclaimedBytes} bytes efetivamente liberados; estimativa prévia: ${estimatedBytes} bytes); ${rep.skippedFiles} em uso/ignorados.`;
          if (rep.errors.length > 0) {
            item.error = rep.errors.join(' | ');
          }
        }
      } catch (err) {
        item.status = 'failed';
        item.error = err instanceof Error ? err.message : String(err);
        item.summary = item.error;
      }

      item.finishedAt = Date.now();
      item.durationMs = item.startedAt ? item.finishedAt - item.startedAt : 0;
      this.recordHistory(item);
      this.emitChange();
    }

    this.queue = { ...this.queue, running: false, finishedAt: Date.now() };
    this.emitChange();
  }

  private recordHistory(item: MaintenanceOpResult): void {
    const ts = Date.now();
    this.logger?.info('maintenance', `${item.title}: ${item.status} (${item.durationMs ?? 0}ms)`);
    try {
      this.db.recordOperation({
        id: `op-maint-${ts}-${crypto.randomBytes(3).toString('hex')}`,
        ts,
        kind: 'apply',
        optimizationIds: [item.id],
        summary: `Manutenção (${item.title}): ${item.status}${item.summary ? ` — ${item.summary}` : ''}`
      });
    } catch {
      // ignore
    }
  }

  private emitChange(): void {
    this.onQueueChanged?.(this.getQueueState());
  }
}
