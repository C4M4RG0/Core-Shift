import { sanitizeConsoleOutput } from '@core/security/console-encoding';
import { isElevationRequiredError } from '@core/security/elevation-error';
import { runBinary, runLongBinary } from '@core/security/exec';
import { serializeScriptParams } from '@core/security/powershell';
import { interpretWinGetExitCode } from '@core/security/windows-exit-codes';
import { globalWindowsOpLock } from '@core/security/windows-op-lock';
import type { AppLogger } from '@core/storage/logger';
import type {
  DebloatCompareItemStatus,
  DebloatRestoreQueueItem,
  DebloatRestoreQueueState,
  DebloatSnapshotCompareItem,
  DebloatSnapshotComparisonReport,
  DebloatSnapshotItem
} from '@shared/types/debloat-backup';
import type { AppsManager, DismExecutor } from './apps-manager';
import type { DebloatSnapshotService } from './debloat-snapshot-service';
import { SystemWinGetAdapter, type WinGetAdapter } from './winget-adapter';
import { WinGetQueueLock } from './winget-lock';

const SAFE_TECH_ID_RX = /^[A-Za-z0-9._\-+~]{2,220}$/;
const SAFE_STORE_ID_RX = /^[A-Z0-9]{12}$/;
const SAFE_MANIFEST_PATH_RX = /^[A-Za-z]:\\[^"'`$;&|<>?\r\n*]+\\AppxManifest\.xml$/i;

export type AppxManifestRegistrar = (manifestPath: string) => Promise<{ exitCode: number; stdout: string; stderr: string }>;

export interface DebloatPresenceResult {
  present: boolean | null;
  detail: string;
}

export type DebloatPresenceChecker = (item: DebloatSnapshotItem) => Promise<DebloatPresenceResult>;

export interface StartDebloatRestoreParams {
  snapshotId: string;
  itemId?: string;
  confirmed: true;
  acceptMsStoreTerms?: boolean;
}

export function validateDebloatRestoreItem(item: DebloatSnapshotItem): { valid: boolean; reason?: string } {
  const recipe = item.restorationRecipe;
  if (recipe.kind === 'manual-guide') return { valid: true };

  if (recipe.kind === 'dism-enable-feature') {
    if (!recipe.featureName || !SAFE_TECH_ID_RX.test(recipe.featureName)) {
      return { valid: false, reason: 'Identificador de recurso opcional inválido no snapshot.' };
    }
    return { valid: true };
  }

  if (recipe.kind === 'dism-add-capability') {
    if (!recipe.capabilityName || !SAFE_TECH_ID_RX.test(recipe.capabilityName)) {
      return { valid: false, reason: 'Identificador de capacidade inválido no snapshot.' };
    }
    return { valid: true };
  }

  if (recipe.kind === 'winget-msstore') {
    if (!recipe.msStoreId || !SAFE_STORE_ID_RX.test(recipe.msStoreId)) {
      return { valid: false, reason: 'ID de produto da Microsoft Store inválido no snapshot.' };
    }
    return { valid: true };
  }

  if (recipe.kind === 'appx-register-manifest') {
    if (!recipe.manifestPath || !SAFE_MANIFEST_PATH_RX.test(recipe.manifestPath)) {
      return { valid: false, reason: 'Caminho de AppxManifest.xml inválido no snapshot.' };
    }
    return { valid: true };
  }

  return { valid: false, reason: 'Receita de restauração desconhecida.' };
}

export function createInventoryPresenceChecker(apps: AppsManager): DebloatPresenceChecker {
  return async (item: DebloatSnapshotItem): Promise<DebloatPresenceResult> => {
    const inv = await apps.getDebloatInventory();
    const targetLower = item.targetId.toLowerCase();
    const sysLower = item.systemIdentifier.toLowerCase();

    if (item.scope === 'appx-user') {
      const found = inv.items.find(
        (i) =>
          i.scope === 'appx-user' &&
          i.status === 'present' &&
          (i.systemIdentifier.toLowerCase() === sysLower ||
            (i.packageFullName?.toLowerCase() ?? '') === targetLower)
      );
      return found
        ? { present: true, detail: `Pacote instalado no usuário atual (${found.version ?? 'presente'}).` }
        : { present: false, detail: 'Pacote não encontrado no usuário atual.' };
    }

    if (item.scope === 'appx-provisioned') {
      if (!inv.provisionedAccessible) {
        return { present: null, detail: 'Execute como Administrador para verificar pacotes provisionados.' };
      }
      const foundProvisioned = inv.items.find(
        (i) =>
          i.scope === 'appx-provisioned' &&
          i.status === 'present' &&
          (i.systemIdentifier.toLowerCase() === sysLower ||
            (i.packageFullName?.toLowerCase() ?? '') === targetLower)
      );
      if (foundProvisioned) {
        return { present: true, detail: 'Pacote provisionado presente novamente no sistema.' };
      }
      const foundUserOnly = inv.items.find(
        (i) =>
          i.scope === 'appx-user' &&
          i.status === 'present' &&
          (i.systemIdentifier.toLowerCase() === sysLower ||
            (i.packageFullName?.toLowerCase() ?? '') === targetLower)
      );
      return {
        present: false,
        detail: foundUserOnly
          ? 'Pacote presente apenas no usuário atual, mas ainda ausente como pacote provisionado do sistema.'
          : 'Pacote provisionado não encontrado no sistema.'
      };
    }

    if (item.scope === 'optional-feature') {
      if (!inv.optionalFeaturesAccessible) {
        return { present: null, detail: 'Execute como Administrador para verificar recursos opcionais.' };
      }
      const found = inv.items.find(
        (i) => i.scope === 'optional-feature' && i.systemIdentifier.toLowerCase() === sysLower
      );
      if (found?.status === 'present') {
        return { present: true, detail: 'Recurso opcional habilitado.' };
      }
      return { present: false, detail: found?.statusDetail ?? 'Recurso opcional desativado.' };
    }

    if (item.scope === 'capability') {
      if (!inv.capabilitiesAccessible) {
        return { present: null, detail: 'Execute como Administrador para verificar capacidades.' };
      }
      const found = inv.items.find(
        (i) => i.scope === 'capability' && i.systemIdentifier.toLowerCase() === sysLower
      );
      if (found?.status === 'present') {
        return { present: true, detail: 'Capacidade instalada.' };
      }
      return { present: false, detail: found?.statusDetail ?? 'Capacidade não instalada.' };
    }

    return { present: null, detail: 'Verificação automática indisponível para este escopo.' };
  };
}

export class DebloatRestoreService {
  private readonly queueListeners = new Set<(state: DebloatRestoreQueueState) => void>();
  private msstoreTermsAccepted: boolean;
  private queueState: DebloatRestoreQueueState = {
    runId: null,
    snapshotId: null,
    running: false,
    stopAfterCurrent: false,
    startedAt: null,
    finishedAt: null,
    items: []
  };

  constructor(
    private readonly snapshots: DebloatSnapshotService,
    private readonly presenceChecker: DebloatPresenceChecker,
    private readonly logger?: AppLogger,
    private readonly dismExecutor: DismExecutor = (args) =>
      runLongBinary('dism', args, { encoding: 'oem', expectedDurationMs: 120_000 }),
    private readonly appxRegistrar: AppxManifestRegistrar = (manifestPath) =>
      runBinary(
        'powershell',
        [
          '-NoLogo',
          '-NoProfile',
          '-NonInteractive',
          '-Command',
          // O caminho vai como dado pela entrada padrão, nunca dentro do comando
          '[Console]::OutputEncoding = [Text.Encoding]::UTF8; $p = [Console]::In.ReadLine() | ConvertFrom-Json; Add-AppxPackage -Register $p.ManifestPath -DisableDevelopmentMode -ErrorAction Stop'
        ],
        { timeoutMs: 60000, encoding: 'utf8', input: `${serializeScriptParams({ ManifestPath: manifestPath })}\n` }
      ),
    private readonly wingetAdapter: WinGetAdapter = new SystemWinGetAdapter(),
    private readonly wingetLock: WinGetQueueLock = new WinGetQueueLock(),
    initialMsStoreTermsAccepted = false
  ) {
    this.msstoreTermsAccepted = initialMsStoreTermsAccepted;
  }

  isMsStoreTermsAccepted(): boolean {
    return this.msstoreTermsAccepted;
  }

  getQueueState(): DebloatRestoreQueueState {
    return {
      ...this.queueState,
      items: this.queueState.items.map((i) => ({ ...i }))
    };
  }

  subscribeQueue(listener: (state: DebloatRestoreQueueState) => void): () => void {
    this.queueListeners.add(listener);
    return () => {
      this.queueListeners.delete(listener);
    };
  }

  private emitQueueState(): void {
    const snap = this.getQueueState();
    for (const fn of this.queueListeners) {
      try {
        fn(snap);
      } catch {
        // ignora erro de assinante
      }
    }
  }

  stopAfterCurrent(): DebloatRestoreQueueState {
    if (this.queueState.running) {
      this.queueState.stopAfterCurrent = true;
      this.emitQueueState();
    }
    return this.getQueueState();
  }

  async compareSnapshot(snapshotId: string): Promise<DebloatSnapshotComparisonReport> {
    const record = this.snapshots.getSnapshot(snapshotId);
    if (!record) {
      throw new Error('Snapshot de Debloat não encontrado.');
    }

    const items: DebloatSnapshotCompareItem[] = [];
    for (const item of record.payload.items) {
      let currentState: DebloatCompareItemStatus = 'unknown';
      let currentDetail = 'Estado atual não verificado.';
      try {
        const check = await this.presenceChecker(item);
        currentDetail = check.detail;
        if (check.present === true) {
          currentState = item.restoredAt !== null ? 'restored' : 'present-again';
        } else if (check.present === false) {
          currentState = 'removed';
        } else {
          currentState = item.restoredAt !== null ? 'restored' : 'unknown';
        }
      } catch (err) {
        currentDetail = err instanceof Error ? err.message : String(err);
        currentState = 'unknown';
      }

      items.push({
        itemId: item.id,
        displayName: item.displayName,
        scope: item.scope,
        systemIdentifier: item.systemIdentifier,
        restorationClass: item.restorationClass,
        restorationRecipe: item.restorationRecipe,
        restoredAt: item.restoredAt,
        currentState,
        currentDetail
      });
    }

    return {
      snapshotId: record.id,
      checkedAt: Date.now(),
      integrityOk: record.integrityOk,
      msstoreTermsAccepted: this.msstoreTermsAccepted,
      items
    };
  }

  startRestore(
    params: StartDebloatRestoreParams,
    onFinished?: (finalState: DebloatRestoreQueueState) => void
  ): DebloatRestoreQueueState {
    if (this.queueState.running) {
      throw new Error('Já existe uma fila de restauração do Debloat em andamento.');
    }

    const runId = `debloat-restore-${Date.now()}`;
    const lockHandle = globalWindowsOpLock.acquire(`debloat-restore:${runId}`, 'Restauração do Debloat');
    let handoffToLoop = false;
    try {
      const record = this.snapshots.getSnapshot(params.snapshotId);
      if (!record) {
        throw new Error('Snapshot de Debloat não encontrado.');
      }
      if (!record.integrityOk) {
        throw new Error('SNAPSHOT_INTEGRITY_INVALID: A integridade SHA-256 deste snapshot é inválida; restauração bloqueada.');
      }

      const selectedItems = params.itemId
        ? record.payload.items.filter((i) => i.id === params.itemId)
        : [...record.payload.items];

      if (selectedItems.length === 0) {
        throw new Error('Nenhum item correspondente encontrado neste snapshot.');
      }

      for (const item of selectedItems) {
        const check = validateDebloatRestoreItem(item);
        if (!check.valid) {
          throw new Error(`INVALID_SNAPSHOT_TARGET: ${check.reason ?? 'Identificador técnico inválido.'}`);
        }
      }

      const needsMsStore = selectedItems.some((i) => i.restorationRecipe.kind === 'winget-msstore');
      if (needsMsStore) {
        if (params.acceptMsStoreTerms === true) {
          this.msstoreTermsAccepted = true;
        }
        if (!this.msstoreTermsAccepted) {
          throw new Error(
            'MSSTORE_TERMS_REQUIRED: O winget exige aceitar os termos de uso da origem msstore antes de reinstalar aplicativos da Microsoft Store.'
          );
        }
      }

      this.queueState = {
        runId,
        snapshotId: record.id,
        running: true,
        stopAfterCurrent: false,
        startedAt: Date.now(),
        finishedAt: null,
        items: selectedItems.map((i) => ({
          itemId: i.id,
          displayName: i.displayName,
          scope: i.scope,
          restorationClass: i.restorationClass,
          status: 'queued',
          message: null,
          manualGuide: i.restorationRecipe.manualGuide ?? null,
          rebootRequired: false,
          startedAt: null,
          finishedAt: null
        }))
      };
      this.emitQueueState();

      handoffToLoop = true;
      void this.runRestoreLoop(record.id, selectedItems, lockHandle, onFinished);
      return this.getQueueState();
    } finally {
      if (!handoffToLoop) {
        lockHandle.release();
      }
    }
  }

  private async runRestoreLoop(
    snapshotId: string,
    selectedItems: DebloatSnapshotItem[],
    lockHandle: { release: () => void },
    onFinished?: (finalState: DebloatRestoreQueueState) => void
  ): Promise<void> {
    const byId = new Map(selectedItems.map((i) => [i.id, i]));
    try {
      for (const qi of this.queueState.items) {
        if (this.queueState.stopAfterCurrent) {
          qi.status = 'not-started';
          qi.message = 'Interrompido após o item anterior.';
          this.emitQueueState();
          continue;
        }

        const item = byId.get(qi.itemId);
        if (!item) continue;
        qi.startedAt = Date.now();

        if (item.restorationRecipe.kind === 'manual-guide') {
          qi.status = 'manual-only';
          qi.message = item.restorationRecipe.summary;
          qi.manualGuide = item.restorationRecipe.manualGuide ?? null;
          qi.finishedAt = Date.now();
          this.emitQueueState();
          continue;
        }

        qi.status = 'restoring';
        qi.message = 'Verificando estado atual…';
        this.emitQueueState();

        try {
          const preCheck = await this.presenceChecker(item);
          if (preCheck.present === true) {
            qi.status = 'already-present';
            qi.message = 'O item já está presente no computador.';
            qi.finishedAt = Date.now();
            this.emitQueueState();
            continue;
          }

          const execResult = await this.executeItemRecipe(item, qi);

          if (execResult.rebootRequired) {
            this.snapshots.markItemRestored(
              snapshotId,
              item.id,
              'Restaurado com reinicialização pendente (código DISM 3010).'
            );
            qi.status = 'restored-reboot-required';
            qi.rebootRequired = true;
            qi.message = 'Restaurado com sucesso. Reinicie o computador para concluir a ativação.';
            qi.finishedAt = Date.now();
            this.emitQueueState();
            continue;
          }

          qi.message = 'Confirmando presença do item após restauração…';
          this.emitQueueState();

          const postCheck = await this.presenceChecker(item);
          if (postCheck.present === true) {
            this.snapshots.markItemRestored(snapshotId, item.id, 'Restaurado e verificado.');
            qi.status = 'restored';
            qi.message = 'Restaurado e confirmado no sistema.';
          } else {
            qi.status = 'failed';
            qi.message = `O comando terminou, mas a verificação não confirmou o item presente (${postCheck.detail}).`;
          }
        } catch (err) {
          qi.status = 'failed';
          qi.message = err instanceof Error ? err.message : String(err);
        } finally {
          qi.finishedAt = Date.now();
          this.emitQueueState();
        }
      }
    } finally {
      this.queueState.running = false;
      this.queueState.finishedAt = Date.now();
      lockHandle.release();
      const finalSnap = this.getQueueState();
      this.emitQueueState();
      onFinished?.(finalSnap);
    }
  }

  private async executeItemRecipe(
    item: DebloatSnapshotItem,
    qi: DebloatRestoreQueueItem
  ): Promise<{ rebootRequired: boolean }> {
    const recipe = item.restorationRecipe;

    if (recipe.kind === 'dism-enable-feature') {
      qi.message = 'Reativando recurso opcional localmente via DISM…';
      this.emitQueueState();
      const res = await this.dismExecutor([
        '/Online',
        '/Enable-Feature',
        `/FeatureName:${recipe.featureName!}`,
        '/All',
        '/NoRestart'
      ]);
      if (res.exitCode !== 0 && res.exitCode !== 3010) {
        const errText = sanitizeConsoleOutput([res.stderr, res.stdout].filter(Boolean).join(' '));
        if (isElevationRequiredError(res.exitCode, errText)) {
          throw new Error('Esta restauração exige executar o CoreShift como Administrador.');
        }
        throw new Error(errText || `DISM retornou código ${res.exitCode}.`);
      }
      this.logger?.info('debloat', `Recurso opcional restaurado: ${recipe.featureName}`, {
        rebootRequired: res.exitCode === 3010
      });
      return { rebootRequired: res.exitCode === 3010 };
    }

    if (recipe.kind === 'dism-add-capability') {
      qi.message = 'Baixando e instalando capacidade via DISM (Windows Update)…';
      this.emitQueueState();
      const res = await this.dismExecutor([
        '/Online',
        '/Add-Capability',
        `/CapabilityName:${recipe.capabilityName!}`
      ]);
      if (res.exitCode !== 0 && res.exitCode !== 3010) {
        const errText = sanitizeConsoleOutput([res.stderr, res.stdout].filter(Boolean).join(' '));
        if (isElevationRequiredError(res.exitCode, errText)) {
          throw new Error('Esta restauração exige executar o CoreShift como Administrador.');
        }
        throw new Error(errText || `DISM retornou código ${res.exitCode}.`);
      }
      this.logger?.info('debloat', `Capacidade restaurada: ${recipe.capabilityName}`, {
        rebootRequired: res.exitCode === 3010
      });
      return { rebootRequired: res.exitCode === 3010 };
    }

    if (recipe.kind === 'appx-register-manifest') {
      qi.message = 'Registrando pacote local a partir do manifesto em disco…';
      this.emitQueueState();
      const res = await this.appxRegistrar(recipe.manifestPath!);
      if (res.exitCode !== 0) {
        throw new Error(sanitizeConsoleOutput(res.stderr) || `Add-AppxPackage retornou código ${res.exitCode}.`);
      }
      this.logger?.info('debloat', `Pacote Appx registrado localmente: ${item.systemIdentifier}`);
      return { rebootRequired: false };
    }

    if (recipe.kind === 'winget-msstore') {
      if (!this.msstoreTermsAccepted) {
        throw new Error('MSSTORE_TERMS_REQUIRED: Aceite os termos da origem msstore antes de prosseguir.');
      }
      if (!this.wingetLock.acquire('debloat-restore')) {
        throw new Error(
          'O WinGet está ocupado em outra fila (Instalar essenciais ou Atualizar aplicativos). Aguarde finalizar e tente novamente.'
        );
      }
      try {
        qi.message = `Reinstalando pela Microsoft Store via winget (${recipe.msStoreId})…`;
        this.emitQueueState();
        const res = await this.wingetAdapter.installPackage(recipe.msStoreId!, 'msstore', undefined, {
          acceptSourceAgreements: true
        });
        const combinedOut = sanitizeConsoleOutput([res.stderr, res.stdout].filter(Boolean).join(' '));
        const wgInfo = interpretWinGetExitCode(res.exitCode, combinedOut);
        if (wgInfo.kind === 'reboot-required' || wgInfo.kind === 'reboot-initiated') {
          this.logger?.info('debloat', `Pacote reinstalado via msstore (reinicialização pendente): ${recipe.msStoreId}`);
          return { rebootRequired: true };
        }
        if (wgInfo.isFailure) {
          const msg = wgInfo.kind !== 'unknown-error' ? wgInfo.message : combinedOut || `winget retornou código ${res.exitCode}.`;
          throw new Error(msg);
        }
        this.logger?.info('debloat', `Pacote reinstalado via msstore: ${recipe.msStoreId}`);
        return { rebootRequired: false };
      } finally {
        this.wingetLock.release('debloat-restore');
      }
    }

    throw new Error('Receita de restauração não suportada.');
  }
}
