import crypto from 'node:crypto';
import { isUacDeniedOrCanceledError } from '@core/security/elevation-error';
import { interpretWinGetExitCode } from '@core/security/windows-exit-codes';
import { globalWindowsOpLock } from '@core/security/windows-op-lock';
import type { CoreDatabase } from '@core/storage/database';
import type { AppLogger } from '@core/storage/logger';
import type {
  AppUpgradeCandidate,
  AppUpgradeQueueItemState,
  AppUpgradeQueueState,
  AppUpgradesScanReport
} from '@shared/types/app-updates';
import { WINGET_OFFICIAL_URL } from './essentials-catalog';
import { SystemWinGetAdapter, type WinGetAdapter } from './winget-adapter';
import { WinGetQueueLock } from './winget-lock';

export class AppsUpdaterService {
  private lastCandidates = new Map<string, AppUpgradeCandidate>();
  private queue: AppUpgradeQueueState = {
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
    private readonly queueLock: WinGetQueueLock = new WinGetQueueLock(),
    private readonly onQueueChanged?: (state: AppUpgradeQueueState) => void
  ) {}

  getQueueState(): AppUpgradeQueueState {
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

  async scanUpgrades(): Promise<AppUpgradesScanReport> {
    const avail = await this.adapter.checkAvailability();
    if (!avail.available) {
      return {
        scannedAt: Date.now(),
        status: 'winget-unavailable',
        wingetVersion: null,
        wingetInstallUrl: WINGET_OFFICIAL_URL,
        message: avail.error ?? 'Instalador de Aplicativo (WinGet) não encontrado neste computador.',
        items: []
      };
    }

    if (!this.adapter.listUpgrades) {
      return {
        scannedAt: Date.now(),
        status: 'inconclusive',
        wingetVersion: avail.version,
        wingetInstallUrl: WINGET_OFFICIAL_URL,
        message: 'Adaptador WinGet não suporta consulta de atualizações.',
        items: []
      };
    }

    const raw = await this.adapter.listUpgrades();
    this.lastCandidates.clear();

    if (raw.status === 'none') {
      return {
        scannedAt: Date.now(),
        status: 'none',
        wingetVersion: avail.version,
        wingetInstallUrl: WINGET_OFFICIAL_URL,
        message: 'Nenhuma atualização de aplicativo encontrada pelo WinGet.',
        items: []
      };
    }

    if (raw.status === 'inconclusive') {
      return {
        scannedAt: Date.now(),
        status: 'inconclusive',
        wingetVersion: avail.version,
        wingetInstallUrl: WINGET_OFFICIAL_URL,
        message: raw.message ?? 'Não foi possível concluir a busca de atualizações.',
        items: []
      };
    }

    const candidates: AppUpgradeCandidate[] = raw.items.map((item, idx) => {
      let eligible = true;
      let ineligibleReason: string | null = null;

      if (item.idTruncated) {
        eligible = false;
        ineligibleReason =
          'ID truncado pelo WinGet (contém reticências). Não é selecionável até que o ID completo possa ser resolvido sem ambiguidade.';
      } else if (item.pinned) {
        eligible = false;
        ineligibleReason = 'Pacote fixado (pinned) no WinGet; atualização automática bloqueada.';
      } else if (!item.source) {
        eligible = false;
        ineligibleReason = 'Fonte do pacote ausente na resposta do WinGet; atualização requer conferência manual.';
      } else if (!/^[A-Za-z0-9._+-]+$/.test(item.wingetId)) {
        eligible = false;
        ineligibleReason = 'Identificador de pacote fora do formato esperado.';
      }

      const offerToken = `upg-${idx}-${crypto
        .createHash('sha1')
        .update(`${item.wingetId}|${item.source ?? ''}|${item.availableVersion}`)
        .digest('hex')
        .slice(0, 10)}`;

      const candidate: AppUpgradeCandidate = {
        offerToken,
        name: item.name,
        wingetId: item.wingetId,
        source: item.source,
        installedVersion: item.installedVersion,
        availableVersion: item.availableVersion,
        idTruncated: item.idTruncated,
        pinned: item.pinned,
        eligible,
        ineligibleReason
      };
      this.lastCandidates.set(offerToken, candidate);
      return candidate;
    });

    return {
      scannedAt: Date.now(),
      status: 'ok',
      wingetVersion: avail.version,
      wingetInstallUrl: WINGET_OFFICIAL_URL,
      message: null,
      items: candidates
    };
  }

  async startQueue(offerTokens: readonly string[], confirmed: boolean): Promise<AppUpgradeQueueState> {
    if (confirmed !== true) {
      throw new Error('CONFIRMATION_REQUIRED: Confirmação explícita obrigatória antes de atualizar.');
    }
    if (this.queue.running || !this.queueLock.acquire('app-updates')) {
      throw new Error(
        'QUEUE_ALREADY_RUNNING: Já existe uma fila do WinGet em andamento (Instalar essenciais ou Atualizar aplicativos).'
      );
    }
    let lockHandle: { release: () => void } | null = null;
    let handoffToLoop = false;
    try {
      lockHandle = globalWindowsOpLock.acquire('app-updates', 'Atualizar aplicativos (WinGet)');
      if (!Array.isArray(offerTokens) || offerTokens.length === 0) {
        throw new Error('EMPTY_SELECTION: Selecione ao menos um aplicativo elegível para atualizar.');
      }

      const selected: AppUpgradeCandidate[] = [];
      const seen = new Set<string>();
      for (const token of offerTokens) {
        if (seen.has(token)) continue;
        seen.add(token);
        const cand = this.lastCandidates.get(token);
        if (!cand) {
          throw new Error(`OFFER_NOT_FOUND: Oferta "${token}" não existe na última busca. Faça uma nova busca.`);
        }
        if (!cand.eligible) {
          throw new Error(
            `OFFER_INELIGIBLE: "${cand.name}" não está elegível (${cand.ineligibleReason ?? 'bloqueado'}).`
          );
        }
        selected.push(cand);
      }

      const now = Date.now();
      this.queue = {
        runId: `upgrun-${now}-${crypto.randomBytes(3).toString('hex')}`,
        running: true,
        stopAfterCurrent: false,
        startedAt: now,
        finishedAt: null,
        items: selected.map((c) => ({
          offerToken: c.offerToken,
          name: c.name,
          wingetId: c.wingetId,
          source: c.source,
          previousVersion: c.installedVersion,
          targetVersion: c.availableVersion,
          actualVersionAfter: null,
          status: 'queued',
          progressPct: null,
          message: 'Aguardando na fila.',
          exitCode: null,
          startedAt: null,
          finishedAt: null
        }))
      };
      this.emitChange();

      handoffToLoop = true;
      const acquiredLock = lockHandle;
      this.activeRunPromise = this.processQueue().finally(() => {
        this.activeRunPromise = null;
        this.queueLock.release('app-updates');
        acquiredLock.release();
      });

      return this.getQueueState();
    } finally {
      if (!handoffToLoop) {
        this.queueLock.release('app-updates');
        lockHandle?.release();
      }
    }
  }

  requestStopAfterCurrent(): AppUpgradeQueueState {
    if (!this.queue.running) return this.getQueueState();
    this.queue = { ...this.queue, stopAfterCurrent: true };
    this.logger?.info('app-updates', 'Usuário solicitou parar atualizações após o aplicativo atual.');
    this.emitChange();
    return this.getQueueState();
  }

  /**
   * Consulta o WinGet de novo e devolve `null` somente quando pacote, versão, fonte e ausência de
   * fixação são os mesmos que o usuário confirmou. Em qualquer outro caso, devolve o resultado do item.
   */
  private async revalidateOffer(
    item: AppUpgradeQueueItemState
  ): Promise<Partial<AppUpgradeQueueItemState> | null> {
    const live = this.adapter.listUpgrades ? await this.adapter.listUpgrades().catch(() => null) : null;
    const inconclusive: Partial<AppUpgradeQueueItemState> = {
      status: 'inconclusive',
      message:
        'O WinGet não confirmou a oferta, e o aplicativo não foi atualizado. Verifique a conexão e tente novamente.'
    };
    if (!live || live.status === 'inconclusive') return inconclusive;

    const id = item.wingetId.toLowerCase();
    const sameId = live.items.filter((x) => !x.idTruncated && x.wingetId.toLowerCase() === id);
    const match = sameId.find((x) => (x.source ?? null) === item.source) ?? sameId[0];

    if (!match) {
      const cutId = live.items.some(
        (x) => x.idTruncated && id.startsWith(x.wingetId.toLowerCase().replace(/(?:…|\.\.\.).*$/, ''))
      );
      if (cutId) return inconclusive;

      // Pode já ter sido atualizado por fora
      const check = await this.adapter.isPackageInstalled(item.wingetId).catch(() => null);
      if (check?.state === 'installed' && check.version === item.targetVersion) {
        return {
          status: 'already-up-to-date',
          actualVersionAfter: check.version,
          exitCode: 0,
          message: `Já atualizado para a versão ${check.version}.`
        };
      }
      return {
        status: 'needs-review',
        message:
          'O WinGet não oferece mais esta atualização, e o aplicativo não foi alterado. Faça uma nova busca antes de atualizar.'
      };
    }

    if (match.pinned) {
      return {
        status: 'needs-review',
        message: 'O pacote foi fixado (pinned) no WinGet após a confirmação. Faça uma nova busca antes de atualizar.'
      };
    }
    if (match.availableVersion !== item.targetVersion || (match.source ?? null) !== item.source) {
      return {
        status: 'needs-review',
        message: `A oferta mudou após a confirmação (nova versão disponível: ${match.availableVersion}, fonte: ${match.source ?? 'desconhecida'}). Faça uma nova busca e revisão antes de atualizar.`
      };
    }
    return null;
  }

  private async processQueue(): Promise<void> {
    try {
      for (const item of this.queue.items) {
        if (this.queue.stopAfterCurrent) {
          item.status = 'not-started';
          item.message = 'Não iniciado (fila interrompida a pedido do usuário).';
          item.finishedAt = Date.now();
          this.emitChange();
          continue;
        }

        item.startedAt = Date.now();
        item.status = 'updating';
        item.progressPct = null;
        item.message = 'Revalidando oferta no WinGet antes de atualizar...';
        this.emitChange();

        try {
          // Revalidação obrigatória: sem a oferta confirmada, nada é executado
          const refusal = await this.revalidateOffer(item);
          if (refusal) {
            Object.assign(item, refusal);
            item.finishedAt = Date.now();
            this.recordHistory(item);
            this.emitChange();
            continue;
          }

          if (!this.adapter.upgradePackage) {
            item.status = 'failed';
            item.message = 'Adaptador WinGet não suporta atualização.';
            item.finishedAt = Date.now();
            this.recordHistory(item);
            this.emitChange();
            continue;
          }

          item.message = `Atualizando ${item.name} (${item.previousVersion} → ${item.targetVersion})...`;
          this.emitChange();

          const res = await this.adapter.upgradePackage(item.wingetId, item.source, (pct) => {
            if (pct !== null && item.status === 'updating') {
              item.progressPct = pct;
              this.emitChange();
            }
          });

          item.exitCode = res.exitCode;
          item.progressPct = null;
          const combinedOut = `${res.stderr} ${res.stdout}`;
          const wgInfo = interpretWinGetExitCode(res.exitCode, combinedOut);

          if (wgInfo.kind === 'reboot-required' || wgInfo.kind === 'reboot-initiated') {
            item.status = 'reboot-required';
            item.message = `${wgInfo.message} (código ${res.exitCode}).`;
            item.finishedAt = Date.now();
            this.recordHistory(item);
            this.emitChange();
            continue;
          }

          if (
            wgInfo.kind === 'already-up-to-date' ||
            wgInfo.kind === 'newer-version-installed' ||
            wgInfo.kind === 'already-installed'
          ) {
            item.status = 'already-up-to-date';
            item.message = wgInfo.message;
            item.finishedAt = Date.now();
            this.recordHistory(item);
            this.emitChange();
            continue;
          }

          // Confirma versão posterior por nova consulta
          item.message = 'Confirmando nova versão instalada...';
          this.emitChange();
          const post = await this.adapter.isPackageInstalled(item.wingetId);
          item.actualVersionAfter = post.version;

          if (res.exitCode === 0) {
            if (
              post.state === 'installed' &&
              post.version &&
              (post.version === item.targetVersion || post.version !== item.previousVersion)
            ) {
              item.status = 'updated';
              item.message = `Atualizado com sucesso (${item.previousVersion} → ${post.version}).`;
            } else {
              item.status = 'inconclusive';
              item.message =
                'O WinGet retornou código 0, mas a nova consulta não confirmou alteração de versão. Verifique o aplicativo manualmente.';
            }
          } else {
            const uacDenied = isUacDeniedOrCanceledError(res.exitCode, combinedOut);
            item.status = 'failed';
            const snippet = `${res.stderr || res.stdout || ''}`.trim().split(/\r?\n/).filter(Boolean).slice(-2).join(' — ');
            item.message =
              wgInfo.kind !== 'unknown-error'
                ? `${wgInfo.message} (código ${res.exitCode}).`
                : uacDenied
                  ? `Atualização cancelada ou elevação (UAC) recusada (código ${res.exitCode}).`
                  : snippet
                    ? `Falha na atualização (código ${res.exitCode}): ${snippet.slice(0, 220)}`
                    : `Falha na atualização (código ${res.exitCode}).`;
          }
        } catch (err) {
          item.status = 'failed';
          item.message = `Erro inesperado ao atualizar: ${err instanceof Error ? err.message : String(err)}`;
        }

        item.finishedAt = Date.now();
        this.recordHistory(item);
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
      this.queue = { ...this.queue, running: false, finishedAt: Date.now() };
      this.emitChange();
    }
  }

  private recordHistory(item: AppUpgradeQueueItemState): void {
    const ts = Date.now();
    this.logger?.info(
      'app-updates',
      `${item.name} [${item.wingetId}] (${item.source ?? 'desconhecida'}): ${item.previousVersion} -> ${item.actualVersionAfter ?? item.targetVersion} (${item.status}, exit=${item.exitCode ?? 'n/a'})`
    );
    try {
      this.db.recordOperation({
        id: `op-upg-${ts}-${crypto.randomBytes(3).toString('hex')}`,
        ts,
        kind: 'apply',
        optimizationIds: [item.wingetId],
        summary: `Atualizar aplicativo: ${item.name} [${item.wingetId}] (${item.source ?? 'n/a'}) ${item.previousVersion} → ${item.actualVersionAfter ?? item.targetVersion} — ${item.status} (código ${item.exitCode ?? 'n/a'})`
      });
    } catch {
      // ignore
    }
  }

  private emitChange(): void {
    this.onQueueChanged?.(this.getQueueState());
  }
}
