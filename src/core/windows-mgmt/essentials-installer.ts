import crypto from 'node:crypto';
import { interpretWinGetExitCode } from '@core/security/windows-exit-codes';
import { globalWindowsOpLock } from '@core/security/windows-op-lock';
import type { CoreDatabase } from '@core/storage/database';
import type { AppLogger } from '@core/storage/logger';
import type {
  EssentialAppId,
  EssentialCatalogItem,
  EssentialCatalogReport,
  EssentialQueueItemState,
  EssentialQueueState
} from '@shared/types/essentials';
import {
  ESSENTIAL_APPS_CATALOG,
  ESSENTIAL_CATALOG_BY_ID,
  ESSENTIAL_DETECT_PATTERNS,
  WINGET_OFFICIAL_URL
} from './essentials-catalog';
import { SystemWinGetAdapter, type WinGetAdapter, type WinGetInstallCheck } from './winget-adapter';
import { WinGetQueueLock } from './winget-lock';

export class EssentialsInstallerService {
  private queue: EssentialQueueState = {
    runId: null,
    running: false,
    stopAfterCurrent: false,
    startedAt: null,
    finishedAt: null,
    items: []
  };

  private activeRunPromise: Promise<void> | null = null;

  constructor(
    private readonly db: CoreDatabase,
    private readonly logger?: AppLogger,
    private readonly adapter: WinGetAdapter = new SystemWinGetAdapter(),
    private readonly onQueueChanged?: (state: EssentialQueueState) => void,
    private readonly delayScale = 1,
    private readonly queueLock: WinGetQueueLock = new WinGetQueueLock()
  ) {}

  getQueueState(): EssentialQueueState {
    return {
      ...this.queue,
      items: this.queue.items.map((item) => ({ ...item }))
    };
  }

  /**
   * Aguarda a conclusão da fila ativa (útil em testes automatizados).
   */
  async waitForIdle(): Promise<void> {
    if (this.activeRunPromise) {
      await this.activeRunPromise;
    }
  }

  async getCatalogStatus(): Promise<EssentialCatalogReport> {
    const avail = await this.adapter.checkAvailability();
    if (!avail.available) {
      return {
        checkedAt: Date.now(),
        wingetAvailable: false,
        wingetVersion: null,
        wingetInstallUrl: WINGET_OFFICIAL_URL,
        wingetError: avail.error ?? 'WinGet indisponível neste sistema.',
        items: ESSENTIAL_APPS_CATALOG.map((def) => ({
          ...def,
          status: 'unavailable',
          statusDetail: 'Instale o Instalador de Aplicativo (WinGet) pelo canal oficial da Microsoft.',
          installedVersion: null,
          availableVersion: null
        }))
      };
    }

    const items: EssentialCatalogItem[] = [];
    for (const def of ESSENTIAL_APPS_CATALOG) {
      const installedCheck = await this.verifyPackageInstalled(def.id, def.wingetId, false);
      if (installedCheck.state === 'installed') {
        items.push({
          ...def,
          status: 'installed',
          statusDetail: installedCheck.version ? `Versão instalada: ${installedCheck.version}` : 'Detectado pelo WinGet.',
          installedVersion: installedCheck.version,
          availableVersion: null
        });
        continue;
      }

      const pkgAvail = await this.adapter.checkPackageAvailable(def.wingetId, def.source);
      if (installedCheck.state === 'inconclusive') {
        items.push({
          ...def,
          status: 'inconclusive',
          statusDetail:
            installedCheck.detail ??
            'Não foi possível confirmar com segurança se este aplicativo já está instalado.',
          installedVersion: null,
          availableVersion: pkgAvail.version
        });
        continue;
      }

      if (pkgAvail.state === 'available') {
        items.push({
          ...def,
          status: 'available',
          statusDetail: pkgAvail.version ? `Disponível na fonte ${def.source} (${pkgAvail.version})` : null,
          installedVersion: null,
          availableVersion: pkgAvail.version
        });
      } else if (pkgAvail.state === 'unavailable') {
        items.push({
          ...def,
          status: 'unavailable',
          statusDetail: pkgAvail.detail ?? `Pacote ${def.wingetId} indisponível na fonte ${def.source}.`,
          installedVersion: null,
          availableVersion: null
        });
      } else {
        items.push({
          ...def,
          status: 'inconclusive',
          statusDetail: pkgAvail.detail ?? 'Não foi possível confirmar a disponibilidade do pacote no WinGet.',
          installedVersion: null,
          availableVersion: null
        });
      }
    }

    return {
      checkedAt: Date.now(),
      wingetAvailable: true,
      wingetVersion: avail.version,
      wingetInstallUrl: WINGET_OFFICIAL_URL,
      wingetError: null,
      items
    };
  }

  async startQueue(ids: readonly string[], confirmed: boolean): Promise<EssentialQueueState> {
    if (confirmed !== true) {
      throw new Error('CONFIRMATION_REQUIRED: É obrigatória a confirmação explícita do usuário antes de instalar.');
    }
    if (this.queue.running || !this.queueLock.acquire('essentials')) {
      throw new Error(
        'QUEUE_ALREADY_RUNNING: Já existe uma fila do WinGet em andamento (Instalar essenciais ou Atualizar aplicativos).'
      );
    }
    let lockHandle: { release: () => void } | null = null;
    let handoffToLoop = false;
    try {
      lockHandle = globalWindowsOpLock.acquire('essentials', 'Instalar essenciais (WinGet)');
      if (!Array.isArray(ids) || ids.length === 0) {
        throw new Error('EMPTY_SELECTION: Selecione ao menos um aplicativo do catálogo.');
      }

      // Valida contra catálogo fechado e remove duplicatas mantendo ordem
      const uniqueValidIds: EssentialAppId[] = [];
      for (const rawId of ids) {
        const def = ESSENTIAL_CATALOG_BY_ID[rawId as EssentialAppId];
        if (!def) {
          throw new Error(`CATALOG_ID_NOT_ALLOWED: Aplicativo "${rawId}" não faz parte do catálogo autorizado.`);
        }
        if (!uniqueValidIds.includes(def.id)) {
          uniqueValidIds.push(def.id);
        }
      }

      // Confirma que o WinGet está disponível antes de iniciar a fila
      const avail = await this.adapter.checkAvailability();
      if (!avail.available) {
        throw new Error(
          `WINGET_UNAVAILABLE: ${avail.error ?? 'Instalador de Aplicativo (WinGet) não encontrado.'}`
        );
      }

      const now = Date.now();
      const runId = `ess-${now}-${crypto.randomBytes(3).toString('hex')}`;
      const queueItems: EssentialQueueItemState[] = uniqueValidIds.map((id) => {
        const def = ESSENTIAL_CATALOG_BY_ID[id];
        return {
          id: def.id,
          name: def.name,
          wingetId: def.wingetId,
          source: def.source,
          status: 'queued',
          progressPct: null,
          message: 'Aguardando na fila.',
          exitCode: null,
          startedAt: null,
          finishedAt: null
        };
      });

      this.queue = {
        runId,
        running: true,
        stopAfterCurrent: false,
        startedAt: now,
        finishedAt: null,
        items: queueItems
      };
      this.emitChange();

      handoffToLoop = true;
      const acquiredLock = lockHandle;
      this.activeRunPromise = this.processQueue().finally(() => {
        this.activeRunPromise = null;
        this.queueLock.release('essentials');
        acquiredLock.release();
      });

      return this.getQueueState();
    } finally {
      if (!handoffToLoop) {
        this.queueLock.release('essentials');
        lockHandle?.release();
      }
    }
  }

  requestStopAfterCurrent(): EssentialQueueState {
    if (!this.queue.running) {
      return this.getQueueState();
    }
    this.queue = { ...this.queue, stopAfterCurrent: true };
    this.logger?.info('essentials', 'Usuário solicitou parar a fila após o aplicativo atual.');
    this.emitChange();
    return this.getQueueState();
  }

  private async processQueue(): Promise<void> {
    let wingetBroken = false;

    try {
      for (let i = 0; i < this.queue.items.length; i++) {
        const item = this.queue.items[i]!;

        // Se o usuário pediu para parar após o atual (ou WinGet ficou inoperante), marca restantes como não iniciados
        if (this.queue.stopAfterCurrent || wingetBroken) {
          item.status = 'not-started';
          item.message = wingetBroken
            ? 'Não iniciado porque o WinGet deixou de responder durante a fila.'
            : 'Não iniciado (fila interrompida a pedido do usuário).';
          item.finishedAt = Date.now();
          this.emitChange();
          continue;
        }

        item.startedAt = Date.now();
        item.status = 'installing';
        item.progressPct = null;
        item.message = 'Verificando se já está instalado...';
        this.emitChange();

        try {
          // 1. Reconfere instalação antes de iniciar o pacote
          const preCheck = await this.verifyPackageInstalled(item.id, item.wingetId, false);
          if (preCheck.state === 'installed') {
            item.status = 'already-installed';
            item.progressPct = null;
            item.exitCode = 0;
            item.message = preCheck.version
              ? `Já instalado (versão ${preCheck.version}).`
              : 'Já instalado neste computador.';
            item.finishedAt = Date.now();
            this.recordHistory(item, 'skipped');
            this.emitChange();
            continue;
          }

          item.message = `Instalando via WinGet (${item.wingetId})...`;
          this.emitChange();

          // 2. Executa instalação oficial via WinGet
          const res = await this.adapter.installPackage(item.wingetId, item.source, (pct) => {
            if (pct !== null && item.status === 'installing') {
              item.progressPct = pct;
              this.emitChange();
            }
          });

          item.exitCode = res.exitCode;
          const combinedOut = `${res.stderr} ${res.stdout}`;
          const wgInfo = interpretWinGetExitCode(res.exitCode, combinedOut);

          // Detecta se a própria ferramenta WinGet ficou indisponível (erro de spawn -1 / ENOENT)
          if (res.exitCode === -1 && /ENOENT|WinGet/i.test(res.stderr)) {
            wingetBroken = true;
            item.status = 'failed';
            item.progressPct = null;
            item.message = res.stderr.trim() || 'WinGet indisponível durante a instalação.';
            item.finishedAt = Date.now();
            this.recordHistory(item, 'failed');
            this.emitChange();
            continue;
          }

          if (wgInfo.kind === 'already-installed' || wgInfo.kind === 'newer-version-installed') {
            item.status = 'already-installed';
            item.progressPct = null;
            item.message = wgInfo.message;
            item.finishedAt = Date.now();
            this.recordHistory(item, 'skipped');
            this.emitChange();
            continue;
          }

          if (wgInfo.kind === 'reboot-required' || wgInfo.kind === 'reboot-initiated') {
            item.status = 'installed';
            item.progressPct = null;
            item.message = `${wgInfo.message} (código ${res.exitCode}).`;
            item.finishedAt = Date.now();
            this.recordHistory(item, 'success');
            this.emitChange();
            continue;
          }

          if (wgInfo.kind === 'failed-reboot-required' || wgInfo.kind === 'agreements-required' || wgInfo.kind === 'cancelled' || wgInfo.kind === 'no-applicable-installer') {
            item.status = 'failed';
            item.progressPct = null;
            item.message = `${wgInfo.message} (código ${res.exitCode}).`;
            item.finishedAt = Date.now();
            this.recordHistory(item, 'failed');
            this.emitChange();
            continue;
          }

          // 2.5. Aguarda instaladores em 2 etapas (ex.: Adobe Reader MSI) para evitar conflito com o próximo item
          const def = ESSENTIAL_CATALOG_BY_ID[item.id];
          const postDelay = Math.round((def?.postInstallDelayMs ?? 0) * this.delayScale);
          if (res.exitCode === 0 && postDelay > 0) {
            item.message = `Aguardando conclusão do instalador em segundo plano (${Math.ceil(postDelay / 1000)}s)...`;
            this.emitChange();
            await new Promise((r) => setTimeout(r, postDelay));
          }

          // 3. Verificação posterior obrigatória do pacote (com fallback local + retry curto pós-instalação)
          item.message = 'Confirmando instalação pelo WinGet e inventário do Windows...';
          this.emitChange();
          const postCheck = await this.verifyPackageInstalled(item.id, item.wingetId, res.exitCode === 0);

          if (res.exitCode === 0 && postCheck.state === 'installed') {
            item.status = 'installed';
            item.progressPct = null;
            item.message = postCheck.version
              ? `Instalado e confirmado (versão ${postCheck.version}).`
              : 'Instalado e confirmado pelo WinGet.';
            this.recordHistory(item, 'success');
          } else if (res.exitCode === 0 && postCheck.state !== 'installed') {
            item.status = 'inconclusive';
            item.progressPct = null;
            item.message =
              'O WinGet retornou código 0, mas a verificação posterior não confirmou o pacote instalado. Verifique o aplicativo manualmente.';
            this.recordHistory(item, 'partial');
          } else if (res.exitCode !== 0 && postCheck.state === 'installed') {
            item.status = 'inconclusive';
            item.progressPct = null;
            item.message = `O instalador retornou código ${res.exitCode}, mas o pacote foi detectado após a execução.`;
            this.recordHistory(item, 'partial');
          } else {
            item.status = 'failed';
            item.progressPct = null;
            const reason = (res.stderr || res.stdout || '').trim().split(/\r?\n/).filter(Boolean).slice(-2).join(' — ');
            item.message = reason
              ? `Falha na instalação (código ${res.exitCode}): ${reason.slice(0, 220)}`
              : `Falha na instalação (código ${res.exitCode}).`;
            this.recordHistory(item, 'failed');
          }
        } catch (err) {
          item.status = 'failed';
          item.progressPct = null;
          item.message = `Erro inesperado na instalação: ${err instanceof Error ? err.message : String(err)}`;
          this.recordHistory(item, 'failed');
        }

        item.finishedAt = Date.now();
        this.emitChange();
      }
    } finally {
      for (const item of this.queue.items) {
        if (item.status === 'queued') {
          item.status = 'not-started';
          item.message = 'Não iniciado devido a encerramento antecipado da fila.';
          item.finishedAt = Date.now();
        }
      }
      this.queue = {
        ...this.queue,
        running: false,
        finishedAt: Date.now()
      };
      this.emitChange();
    }
  }

  private async verifyPackageInstalled(
    id: EssentialAppId,
    wingetId: string,
    allowPostInstallRetry: boolean
  ): Promise<WinGetInstallCheck> {
    const patterns = ESSENTIAL_DETECT_PATTERNS[id] ?? [];

    // 1. Verifica via WinGet
    const primary = await this.adapter.isPackageInstalled(wingetId);
    if (primary.state === 'installed') return primary;

    // 2. Fallback rápido no inventário local (Registro Uninstall + Appx)
    if (this.adapter.findInInstalledInventory && patterns.length > 0) {
      const local = await this.adapter.findInInstalledInventory(patterns);
      if (local.state === 'installed') return local;
    }

    // 3. Após `winget install` retornar 0, alguns instaladores levam 1–2s para gravar a chave Uninstall
    if (allowPostInstallRetry && this.adapter.findInInstalledInventory) {
      await new Promise((r) => setTimeout(r, 1500));
      const retryLocal = await this.adapter.findInInstalledInventory(patterns);
      if (retryLocal.state === 'installed') return retryLocal;
      const retryWinget = await this.adapter.isPackageInstalled(wingetId);
      if (retryWinget.state === 'installed') return retryWinget;
    }

    return primary;
  }

  private recordHistory(
    item: EssentialQueueItemState,
    _status: 'success' | 'failed' | 'partial' | 'skipped'
  ): void {
    const ts = Date.now();
    this.logger?.info('essentials', `${item.name} (${item.wingetId}, fonte ${item.source}): ${item.status}`, {
      exitCode: item.exitCode,
      message: item.message
    });
    try {
      this.db.recordOperation({
        id: `op-ess-${ts}-${crypto.randomBytes(3).toString('hex')}`,
        ts,
        kind: 'apply',
        optimizationIds: [item.wingetId],
        summary: `Instalar essencial: ${item.name} [${item.wingetId}] (fonte: ${item.source}) — ${item.status}${item.message ? ` — ${item.message}` : ''}`
      });
    } catch {
      // Não interrompe a fila caso o banco esteja indisponível
    }
  }

  private emitChange(): void {
    this.onQueueChanged?.(this.getQueueState());
  }
}
