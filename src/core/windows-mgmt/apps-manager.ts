import { sanitizeConsoleOutput } from '@core/security/console-encoding';
import { isElevationRequiredError } from '@core/security/elevation-error';
import { runBinary, runLongBinary } from '@core/security/exec';
import { globalWindowsOpLock } from '@core/security/windows-op-lock';
import { runScriptJson } from '@core/security/powershell';
import type { AppLogger } from '@core/storage/logger';
import type {
  DebloatBatchTarget,
  DebloatElevatedRemovalResult,
  DebloatElevatedScope,
  DebloatInventoryItem,
  DebloatInventoryReport,
  DebloatQueueState,
  DebloatSnapshotItem,
  InstalledAppEntry
} from '@shared/types/management';
import { AppIconResolver, type AppIconSource, type FileIconExtractor } from './app-icon-resolver';
import {
  buildReinstallGuide,
  evaluateAppProtection,
  extractFriendlyPublisher,
  isElevatedRemovalAllowed,
  resolveInstallOrigin,
  type AppxRemover,
  type DismExecutor,
  type RawDebloatExtendedInventory,
  type RawInstalledApp
} from './apps-metadata';
import {
  matchDebloatCatalogByAppx,
  matchDebloatCatalogByCapability,
  matchDebloatCatalogByOptionalFeature,
  matchDebloatCatalogByWin32
} from './debloat-catalog';
import { buildDebloatInventory } from './debloat-inventory';
import {
  buildSnapshotItemForAppxUser,
  buildSnapshotItemForElevated,
  recordPreRemovalSnapshot
} from './debloat-snapshot-builder';
import type { DebloatSnapshotService } from './debloat-snapshot-service';

export {
  buildReinstallGuide,
  evaluateAppProtection,
  extractFriendlyPublisher,
  isElevatedRemovalAllowed,
  type AppxRemover,
  type DismExecutor,
  type RawDebloatExtendedInventory,
  type RawInstalledApp
};

export class AppsManager {
  private readonly iconResolver: AppIconResolver;
  private readonly iconSourcesById = new Map<string, AppIconSource>();
  private readonly lastInventoryByKey = new Map<string, DebloatInventoryItem>();
  private readonly queueListeners = new Set<(state: DebloatQueueState) => void>();
  private queueState: DebloatQueueState = {
    runId: null,
    running: false,
    stopAfterCurrent: false,
    startedAt: null,
    finishedAt: null,
    items: []
  };

  constructor(
    private readonly logger?: AppLogger,
    private readonly fetcher: () => Promise<{ apps: RawInstalledApp[] }> = () =>
      runScriptJson<{ apps: RawInstalledApp[] }>('apps-list', {}, 30000),
    extractFileIconPng?: FileIconExtractor,
    private readonly extendedFetcher: () => Promise<RawDebloatExtendedInventory> = () =>
      runScriptJson<RawDebloatExtendedInventory>('debloat-inventory', {}, 45000),
    private readonly appxRemover: AppxRemover = (packageFullName) =>
      runBinary(
        'powershell',
        [
          '-NoLogo',
          '-NoProfile',
          '-NonInteractive',
          '-Command',
          `[Console]::OutputEncoding = [Text.Encoding]::UTF8; Remove-AppxPackage -Package '${packageFullName}' -ErrorAction Stop`
        ],
        { timeoutMs: 30000, encoding: 'utf8' }
      ),
    private readonly dismExecutor: DismExecutor = (args) =>
      runLongBinary('dism', args, { encoding: 'oem', expectedDurationMs: 120_000 }),
    private readonly debloatSnapshots?: DebloatSnapshotService
  ) {
    this.iconResolver = new AppIconResolver(extractFileIconPng);
  }

  getDebloatQueueState(): DebloatQueueState {
    return {
      ...this.queueState,
      items: this.queueState.items.map((i) => ({ ...i }))
    };
  }

  subscribeDebloatQueue(listener: (state: DebloatQueueState) => void): () => void {
    this.queueListeners.add(listener);
    return () => {
      this.queueListeners.delete(listener);
    };
  }

  private emitQueueState(): void {
    const snap = this.getDebloatQueueState();
    for (const fn of this.queueListeners) {
      try {
        fn(snap);
      } catch {
        // ignora falha de assinante
      }
    }
  }

  stopDebloatBatchAfterCurrent(): DebloatQueueState {
    if (this.queueState.running) {
      this.queueState.stopAfterCurrent = true;
      this.emitQueueState();
    }
    return this.getDebloatQueueState();
  }

  async resolveIcon(appId: string): Promise<string | null> {
    const src = this.iconSourcesById.get(appId);
    if (!src) return null;
    return this.iconResolver.resolve(appId, src);
  }

  async list(): Promise<InstalledAppEntry[]> {
    const raw = await this.fetcher();
    this.iconSourcesById.clear();

    return (raw.apps ?? [])
      .map((a, idx) => {
        // A proteção SEMPRE usa o identificador original e imutável do pacote (`a.name`)
        const prot = evaluateAppProtection(a.name, a.category);
        const removable = a.category === 'store-appx' && Boolean(a.packageFullName) && !prot.protected;
        const id = `${a.category}:${a.packageFullName ?? a.name}:${idx}`;

        const rawDisplay = a.displayName?.trim() || null;
        const unresolvedResource = Boolean(rawDisplay && /^ms-resource:/i.test(rawDisplay));
        const resolvedDisplayName = !rawDisplay || unresolvedResource ? a.name : rawDisplay;
        const displayNameFallbackUsed = !rawDisplay || unresolvedResource;

        const pub = extractFriendlyPublisher(a.publisherDisplayName, a.publisher);
        const isAppx = a.category !== 'win32';

        const hasIconCandidate = isAppx
          ? Boolean(a.installLocation && a.manifestLogoRelPath)
          : Boolean(a.displayIcon);

        if (hasIconCandidate) {
          this.iconSourcesById.set(id, {
            kind: isAppx ? 'appx' : 'win32',
            installLocation: a.installLocation ?? null,
            manifestLogoRelPath: a.manifestLogoRelPath ?? null,
            displayIcon: a.displayIcon ?? null
          });
        }

        const catalogMatch = isAppx
          ? matchDebloatCatalogByAppx(a.name)
          : matchDebloatCatalogByWin32(resolvedDisplayName, a.name);

        return {
          id,
          name: a.name,
          displayName: resolvedDisplayName,
          publisher: pub.friendly,
          publisherCertificate: pub.certificate,
          version: a.version,
          category: prot.protected && a.category === 'store-appx' ? 'system-essential' : a.category,
          packageType: isAppx ? ('Appx/MSIX' as const) : ('Win32' as const),
          systemIdentifier: a.name,
          packageFullName: a.packageFullName,
          packageFamilyName: a.packageFamilyName ?? null,
          installLocation: a.installLocation ?? null,
          installOrigin: resolveInstallOrigin(a),
          installScope: a.installScope ?? (isAppx ? 'Usuário' : 'Não identificado'),
          architecture: a.architecture ?? null,
          signatureKind: a.signatureKind ?? null,
          wingetId: null,
          wingetSource: null,
          hasIconCandidate,
          displayNameFallbackUsed,
          removable,
          protected: prot.protected,
          protectedReason: prot.reason,
          reinstallGuide: buildReinstallGuide(a.category, a.signatureKind, null, null),
          debloatCategory: catalogMatch?.category ?? (prot.protected ? 'system-protected' : 'other'),
          debloatRisk: prot.protected ? 'protected' : catalogMatch?.risk ?? 'moderate',
          dependenciesNote: catalogMatch?.dependenciesNote ?? null,
          alternativeAction: catalogMatch?.alternativeAction ?? null,
          requiresIndividualAction: catalogMatch?.requiresIndividualAction ?? false,
          presetTags: catalogMatch?.presetTags ? [...catalogMatch.presetTags] : []
        };
      })
      .sort((a, b) => a.displayName.localeCompare(b.displayName, 'pt-BR'));
  }

  /**
   * Inventário ampliado somente leitura para o Debloat (Etapa 2A).
   * Combina Appx do usuário atual, pacotes provisionados, Win32 rastreados,
   * Optional Features e Capabilities, diferenciando escopos e motivos de ausência/proteção.
   */
  async getDebloatInventory(): Promise<DebloatInventoryReport> {
    const [installed, extended] = await Promise.all([this.list(), this.extendedFetcher()]);
    const { report, inventoryByKey } = buildDebloatInventory(installed, extended);
    this.lastInventoryByKey.clear();
    for (const [key, item] of inventoryByKey) {
      this.lastInventoryByKey.set(key, item);
    }
    return report;
  }

  /**
   * Remove exclusivamente um pacote Microsoft Store (Appx) do usuário atual
   * após checagem dupla contra a lista de proteção usando o identificador imutável.
   */
  async removeAppx(
    name: string,
    packageFullName: string
  ): Promise<{ removed: boolean; reinstallGuide: string | null }> {
    this.assertAppxRemovable(name, packageFullName);
    return globalWindowsOpLock.withLock('debloat-single:appx', 'Remoção de aplicativo', async () => {
      const snapItem = buildSnapshotItemForAppxUser(this.lastInventoryByKey, name, packageFullName);
      recordPreRemovalSnapshot(this.debloatSnapshots, this.logger, `Debloat: ${snapItem.displayName}`, 'single', [snapItem]);
      return this.removeAppxUnderLock(name, packageFullName);
    });
  }

  private assertAppxRemovable(name: string, packageFullName: string): void {
    const prot = evaluateAppProtection(name, 'store-appx');
    if (prot.protected) {
      throw new Error(`APP_PROTECTED: ${prot.reason}`);
    }
    if (!/^[A-Za-z0-9._\-+~]{5,200}$/.test(packageFullName)) {
      throw new Error('Identificador PackageFullName inválido.');
    }
  }

  /** Remove um pacote sem reservar a trava: quem chama já deve segurá-la (remoção individual ou lote). */
  private async removeAppxUnderLock(
    name: string,
    packageFullName: string
  ): Promise<{ removed: boolean; reinstallGuide: string | null }> {
    this.assertAppxRemovable(name, packageFullName);
    const res = await this.appxRemover(packageFullName);
    if (res.exitCode !== 0) {
      throw new Error(sanitizeConsoleOutput(res.stderr) || `Falha ao remover pacote (código ${res.exitCode}).`);
    }
    const catalogMatch = matchDebloatCatalogByAppx(name);
    const reinstallGuide = catalogMatch?.reinstallHint ?? buildReinstallGuide('store-appx', null, null, null);
    this.logger?.info('debloat', `Pacote Appx removido pelo usuário: ${name} (${packageFullName})`);
    return { removed: true, reinstallGuide };
  }

  /**
   * Executa remoção sequencial seletiva de pacotes Appx do usuário atual (Etapa 2B).
   * Revalida proteção imediatamente antes de cada item, grava snapshot obrigatório antes de iniciar,
   * suporta parar após o item atual e devolve relatório completo por item com orientação de reinstalação.
   */
  startDebloatBatch(
    targets: readonly DebloatBatchTarget[],
    onFinished?: (finalState: DebloatQueueState) => void
  ): DebloatQueueState {
    if (this.queueState.running) {
      throw new Error('Já existe uma fila de remoção de aplicativos em andamento.');
    }

    const runId = `debloat-${Date.now()}`;
    const lockHandle = globalWindowsOpLock.acquire(`debloat-batch:${runId}`, 'Remoção em lote (Debloat)');
    let handoffToLoop = false;
    try {
      const seen = new Set<string>();
      const uniqueTargets: DebloatBatchTarget[] = [];
      for (const t of targets) {
        const key = t.packageFullName.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        uniqueTargets.push(t);
      }

      if (uniqueTargets.length === 0) {
        throw new Error('Selecione ao menos um pacote elegível para remoção.');
      }

      const eligibleSnapshotItems: DebloatSnapshotItem[] = [];
      for (const t of uniqueTargets) {
        const prot = evaluateAppProtection(t.name, 'store-appx');
        const cat = matchDebloatCatalogByAppx(t.name);
        if (prot.protected || cat?.protected) continue;
        eligibleSnapshotItems.push(
          buildSnapshotItemForAppxUser(this.lastInventoryByKey, t.name, t.packageFullName, t.displayName)
        );
      }

      if (eligibleSnapshotItems.length > 0) {
        const batchLabel =
          eligibleSnapshotItems.length === 1
            ? `Debloat: ${eligibleSnapshotItems[0]!.displayName}`
            : `Debloat em lote (${eligibleSnapshotItems.length} itens)`;
        recordPreRemovalSnapshot(this.debloatSnapshots, this.logger, batchLabel, 'batch', eligibleSnapshotItems);
      }

      this.queueState = {
        runId,
        running: true,
        stopAfterCurrent: false,
        startedAt: Date.now(),
        finishedAt: null,
        items: uniqueTargets.map((t) => {
          const cat = matchDebloatCatalogByAppx(t.name);
          return {
            name: t.name,
            packageFullName: t.packageFullName,
            displayName: t.displayName,
            status: 'queued',
            message: null,
            reinstallGuide: cat?.reinstallHint ?? buildReinstallGuide('store-appx', null, null, null),
            startedAt: null,
            finishedAt: null
          };
        })
      };
      this.emitQueueState();

      handoffToLoop = true;
      void this.runDebloatQueueLoop(lockHandle, onFinished);
      return this.getDebloatQueueState();
    } finally {
      if (!handoffToLoop) {
        lockHandle.release();
      }
    }
  }

  private async runDebloatQueueLoop(
    lockHandle: { release: () => void },
    onFinished?: (finalState: DebloatQueueState) => void
  ): Promise<void> {
    try {
      for (const item of this.queueState.items) {
        if (this.queueState.stopAfterCurrent) {
          item.status = 'not-started';
          item.message = 'Cancelado pelo usuário antes de iniciar.';
          this.emitQueueState();
          continue;
        }

        item.startedAt = Date.now();
        // Revalidação obrigatória imediatamente antes de agir
        const prot = evaluateAppProtection(item.name, 'store-appx');
        const cat = matchDebloatCatalogByAppx(item.name);
        if (prot.protected || cat?.protected) {
          item.status = 'blocked-protected';
          item.message = prot.reason ?? cat?.protectedReason ?? 'Pacote protegido pelo CoreShift.';
          item.finishedAt = Date.now();
          this.emitQueueState();
          continue;
        }

        item.status = 'removing';
        item.message = 'Removendo pacote do usuário atual…';
        this.emitQueueState();

        try {
          const res = await this.removeAppxUnderLock(item.name, item.packageFullName);
          item.status = 'removed';
          item.reinstallGuide = res.reinstallGuide ?? item.reinstallGuide;
          item.message = 'Removido do usuário atual com sucesso.';
        } catch (err) {
          item.status = 'failed';
          item.message = err instanceof Error ? err.message : String(err);
        } finally {
          item.finishedAt = Date.now();
          this.emitQueueState();
        }
      }
    } finally {
      this.queueState.running = false;
      this.queueState.finishedAt = Date.now();
      lockHandle.release();
      const finalSnap = this.getDebloatQueueState();
      this.emitQueueState();
      onFinished?.(finalSnap);
    }
  }

  /**
   * Remoção elevada individual via DISM (sem shell) para pacotes provisionados,
   * Optional Features e Capabilities aprovados na allowlist fechada (Etapa 3B).
   */
  async removeElevatedDebloatItem(
    scope: DebloatElevatedScope,
    name: string,
    targetId: string
  ): Promise<DebloatElevatedRemovalResult> {
    if (!/^[A-Za-z0-9._\-+~]{2,220}$/.test(targetId)) {
      throw new Error('Identificador técnico inválido para remoção elevada.');
    }

    const check = isElevatedRemovalAllowed(scope, name, targetId);
    if (!check.allowed) {
      throw new Error(`APP_PROTECTED: ${check.reason ?? 'Operação não permitida para este componente.'}`);
    }

    return globalWindowsOpLock.withLock('debloat-single:elevated', 'Remoção de recurso do Windows (DISM)', async () => {
      const snapItem = buildSnapshotItemForElevated(this.lastInventoryByKey, scope, name, targetId);
      recordPreRemovalSnapshot(this.debloatSnapshots, this.logger, `Debloat (Admin): ${snapItem.displayName}`, 'elevated', [snapItem]);

      let args: string[];
      let reinstallGuide: string | null = null;
      if (scope === 'appx-provisioned') {
        args = ['/Online', '/Remove-ProvisionedAppxPackage', `/PackageName:${targetId}`];
        const cat = matchDebloatCatalogByAppx(name);
        reinstallGuide = cat?.reinstallHint ?? buildReinstallGuide('store-appx', null, null, null);
      } else if (scope === 'optional-feature') {
        args = ['/Online', '/Disable-Feature', `/FeatureName:${targetId}`, '/NoRestart'];
        const cat = matchDebloatCatalogByOptionalFeature(targetId);
        reinstallGuide = cat?.reinstallHint ?? `Reativável via DISM /Online /Enable-Feature /FeatureName:${targetId}`;
      } else {
        args = ['/Online', '/Remove-Capability', `/CapabilityName:${targetId}`];
        const cat = matchDebloatCatalogByCapability(targetId);
        reinstallGuide = cat?.reinstallHint ?? `Reinstalável via Recursos Opcionais (${targetId}).`;
      }

      const res = await this.dismExecutor(args);
      // 0 = sucesso; 3010 = sucesso com reinicialização pendente (ERROR_SUCCESS_REBOOT_REQUIRED)
      if (res.exitCode !== 0 && res.exitCode !== 3010) {
        const errText = sanitizeConsoleOutput([res.stderr, res.stdout].filter(Boolean).join(' '));
        if (isElevationRequiredError(res.exitCode, errText)) {
          throw new Error('Esta operação exige que o CoreShift seja executado como Administrador.');
        }
        throw new Error(errText || `DISM retornou código ${res.exitCode}.`);
      }

      const rebootRequired = res.exitCode === 3010;
      this.logger?.info('debloat', `Remoção elevada concluída (${scope}): ${targetId}`, { rebootRequired });
      return {
        removed: true,
        rebootRequired,
        reinstallGuide,
        message: rebootRequired
          ? 'Operação concluída com sucesso. Reinicie o computador para finalizar a alteração.'
          : 'Operação elevada concluída com sucesso.'
      };
    });
  }
}
