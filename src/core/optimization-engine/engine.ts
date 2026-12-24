import { randomUUID } from 'node:crypto';
import { pluralPt } from '@shared/lib/plural-pt';
import {
  RESTART_ORDER,
  RISK_ORDER,
  type ChangeObservation,
  type CompatibilityIssue,
  type DetectionResult,
  type OptimizationDefinition,
  type PlanBlockReason,
  type PlannedChange,
  type PlannedOptimization,
  type RestartRequirement,
  type RiskLevel,
  type SimulationPlan,
  type SystemContext
} from '@shared/types/optimization';
import type {
  ApplyExecutionReport,
  ApplyItemResult,
  RevertExecutionReport,
  SnapshotChangeRecord,
  SnapshotOptimizationEntry
} from '@shared/types/backup';
import type { BackupService } from '@core/backup/backup-service';
import {
  isImportedSnapshot,
  validateSnapshotEntryAgainstCatalog
} from '@core/backup/imported-backup-validator';
import { valuesMatch, type RegistryReader } from './registry-reader';
import {
  SUPPORTED_REGISTRY_WRITE_TYPES,
  type RegistryWriter,
  type SupportedRegistryWriteType
} from './registry-writer';

export class OptimizationEngine {
  private readonly byId = new Map<string, OptimizationDefinition>();

  constructor(
    definitions: readonly OptimizationDefinition[],
    private readonly registry: RegistryReader,
    private readonly options: { allowApply?: boolean; writer?: RegistryWriter } = {}
  ) {
    for (const def of definitions) {
      if (this.byId.has(def.id)) {
        throw new Error(`Otimização duplicada no catálogo: ${def.id}`);
      }
      this.byId.set(def.id, def);
    }
  }

  list(): OptimizationDefinition[] {
    return Array.from(this.byId.values());
  }

  get(id: string): OptimizationDefinition | undefined {
    return this.byId.get(id);
  }

  checkCompatibility(def: OptimizationDefinition, ctx: SystemContext): CompatibilityIssue[] {
    const issues: CompatibilityIssue[] = [];
    const rule = def.compatibility;

    if (ctx.build === null) {
      issues.push({ code: 'UNKNOWN_SYSTEM', detail: 'Build do Windows não identificado.' });
      return issues;
    }

    const osTag = ctx.isWindows11 ? 'win11' : 'win10';
    if (!rule.os.includes(osTag)) {
      issues.push({
        code: 'OS_NOT_SUPPORTED',
        detail: `Compatível apenas com: ${rule.os.join(', ').toUpperCase()}.`
      });
    }

    if (rule.minBuild !== undefined && ctx.build < rule.minBuild) {
      issues.push({
        code: 'BUILD_TOO_OLD',
        detail: `Requer build ${rule.minBuild} ou superior (atual: ${ctx.build}).`
      });
    }

    if (rule.maxBuild !== undefined && ctx.build > rule.maxBuild) {
      issues.push({
        code: 'BUILD_TOO_NEW',
        detail: `Suportado até o build ${rule.maxBuild} (atual: ${ctx.build}).`
      });
    }

    if (rule.excludedEditions && ctx.editionId && rule.excludedEditions.includes(ctx.editionId)) {
      issues.push({
        code: 'EDITION_EXCLUDED',
        detail: `Não suportado na edição ${ctx.editionId}.`
      });
    }

    if (rule.chassis && rule.chassis.length > 0) {
      if (ctx.chassis !== 'desktop' && ctx.chassis !== 'notebook') {
        issues.push({
          code: 'CHASSIS_NOT_SUPPORTED',
          detail: 'Tipo de chassi não identificado para validar compatibilidade.'
        });
      } else if (!rule.chassis.includes(ctx.chassis)) {
        issues.push({
          code: 'CHASSIS_NOT_SUPPORTED',
          detail: `Disponível apenas para: ${rule.chassis.join(', ')}.`
        });
      }
    }

    if (rule.gpuVendors && rule.gpuVendors.length > 0) {
      const hasMatchingGpu = ctx.gpuVendors.some((v) =>
        rule.gpuVendors!.includes(v as 'NVIDIA' | 'AMD' | 'Intel')
      );
      if (!hasMatchingGpu) {
        issues.push({
          code: 'GPU_NOT_SUPPORTED',
          detail: `Requer GPU de um dos fabricantes: ${rule.gpuVendors.join(', ')}.`
        });
      }
    }

    return issues;
  }

  async detect(id: string, ctx: SystemContext): Promise<DetectionResult> {
    const def = this.byId.get(id);
    if (!def) {
      return {
        id,
        state: 'unknown',
        observations: [],
        compatibility: [],
        detectedAt: Date.now(),
        error: `Otimização não encontrada: ${id}`
      };
    }

    const compatibility = this.checkCompatibility(def, ctx);
    const observations: ChangeObservation[] = [];
    let readErrors = 0;

    for (const change of def.changes) {
      const current = await this.registry.read(change.hive, change.key, change.name);
      if (current.error) readErrors += 1;
      observations.push({
        change,
        current,
        matchesTarget: valuesMatch(current, change.target)
      });
    }

    let state: DetectionResult['state'];
    if (compatibility.length > 0) {
      state = 'incompatible';
    } else if (readErrors > 0) {
      state = 'unknown';
    } else if (observations.length > 0 && observations.every((o) => o.matchesTarget)) {
      state = 'applied';
    } else if (observations.some((o) => o.matchesTarget)) {
      state = 'partial';
    } else {
      state = 'not-applied';
    }

    return {
      id,
      state,
      observations,
      compatibility,
      detectedAt: Date.now(),
      error: readErrors > 0 ? 'Erro ao ler uma ou mais entradas do Registro.' : undefined
    };
  }

  async detectMany(ids: readonly string[] | undefined, ctx: SystemContext): Promise<DetectionResult[]> {
    const targetIds = ids && ids.length > 0 ? Array.from(new Set(ids)) : Array.from(this.byId.keys());
    const results: DetectionResult[] = [];
    for (const id of targetIds) {
      results.push(await this.detect(id, ctx));
    }
    return results;
  }

  async simulate(ids: readonly string[], ctx: SystemContext): Promise<SimulationPlan> {
    const uniqueIds = Array.from(new Set(ids));
    const selectedSet = new Set(uniqueIds);
    const detections = new Map<string, DetectionResult>();

    for (const id of uniqueIds) {
      detections.set(id, await this.detect(id, ctx));
    }

    const items: PlannedOptimization[] = [];
    let highestRisk: RiskLevel = 'safe';
    let highestRestart: RestartRequirement = 'none';
    let requiresAdmin = false;
    const irreversible: string[] = [];

    for (const id of uniqueIds) {
      const def = this.byId.get(id);
      if (!def) {
        items.push({
          id,
          name: id,
          risk: 'safe',
          requiresAdmin: false,
          restart: 'none',
          reversible: true,
          currentState: 'unknown',
          willApply: false,
          blockedBy: ['UNKNOWN_ID'],
          blockDetails: ['Identificador não existe no catálogo.'],
          changes: []
        });
        continue;
      }

      const det = detections.get(id)!;
      const blockedBy: PlanBlockReason[] = [];
      const blockDetails: string[] = [];

      if (def.detectOnly) {
        blockedBy.push('DETECT_ONLY');
        blockDetails.push('Item exclusivamente de diagnóstico (somente leitura).');
      }
      if (def.requiresAdmin && !ctx.userIsAdmin) {
        blockedBy.push('REQUIRES_ADMIN');
        blockDetails.push('Exige privilégios de administrador (o CoreShift está executando como usuário padrão).');
      }
      if (det.compatibility.length > 0) {
        blockedBy.push('INCOMPATIBLE');
        for (const issue of det.compatibility) {
          blockDetails.push(issue.detail ?? issue.code);
        }
      }
      if (det.state === 'unknown') {
        blockedBy.push('DETECTION_FAILED');
        blockDetails.push(det.error ?? 'Não foi possível ler o estado atual.');
      }
      if (det.state === 'applied') {
        blockedBy.push('ALREADY_APPLIED');
        blockDetails.push('O estado desejado já está ativo no sistema.');
      }

      for (const conflictId of def.conflicts) {
        if (selectedSet.has(conflictId)) {
          blockedBy.push('CONFLICT');
          blockDetails.push(`Conflita com outra otimização selecionada: ${conflictId}.`);
        }
      }

      for (const depId of def.dependencies) {
        if (!selectedSet.has(depId)) {
          const depDet = await this.detect(depId, ctx);
          if (depDet.state !== 'applied') {
            blockedBy.push('MISSING_DEPENDENCY');
            blockDetails.push(`Depende de "${depId}", que não está aplicada nem selecionada.`);
          }
        }
      }

      const willApply = blockedBy.length === 0;
      const changes: PlannedChange[] = det.observations.map((obs) => {
        if (!willApply || obs.matchesTarget) {
          return {
            change: obs.change,
            current: obs.current,
            action: 'none',
            revertStrategy: 'nothing'
          };
        }
        return {
          change: obs.change,
          current: obs.current,
          action: 'set',
          revertStrategy: obs.current.exists ? 'restore-value' : 'delete-value'
        };
      });

      if (willApply) {
        if (RISK_ORDER[def.risk] > RISK_ORDER[highestRisk]) highestRisk = def.risk;
        if (RESTART_ORDER[def.restart] > RESTART_ORDER[highestRestart]) highestRestart = def.restart;
        if (def.requiresAdmin) requiresAdmin = true;
        if (!def.reversible) irreversible.push(def.id);
      }

      items.push({
        id: def.id,
        name: def.name,
        risk: def.risk,
        requiresAdmin: def.requiresAdmin,
        restart: def.restart,
        reversible: def.reversible,
        currentState: det.state,
        willApply,
        blockedBy,
        blockDetails,
        changes
      });
    }

    const willApplyCount = items.filter((i) => i.willApply).length;

    return {
      id: randomUUID(),
      createdAt: Date.now(),
      items,
      summary: {
        total: items.length,
        willApply: willApplyCount,
        skipped: items.length - willApplyCount,
        requiresAdmin,
        restart: highestRestart,
        highestRisk,
        irreversible
      },
      applyAvailable: Boolean(this.options.allowApply && this.options.writer),
      applyUnavailableReason:
        this.options.allowApply && this.options.writer
          ? undefined
          : 'A aplicação real está desabilitada nesta instância do motor (somente simulação).'
    };
  }

  /**
   * Aplica otimizações selecionadas SOMENTE após criar um snapshot completo no BackupService.
   * Verifica cada escrita relendo o Registro; em caso de falha parcial, reverte o item com falha.
   */
  async apply(
    ids: readonly string[],
    ctx: SystemContext,
    backup: BackupService,
    opts?: { label?: string; sourceProfile?: string | null }
  ): Promise<ApplyExecutionReport> {
    if (!this.options.allowApply || !this.options.writer) {
      throw new Error('APPLY_DISABLED: A aplicação real não está habilitada nesta instância do motor.');
    }

    const plan = await this.simulate(ids, ctx);
    const itemsResult: ApplyItemResult[] = [];

    for (const skipped of plan.items.filter((i) => !i.willApply)) {
      itemsResult.push({
        optimizationId: skipped.id,
        optimizationName: skipped.name,
        status: 'skipped',
        reason: skipped.blockDetails.join(' ') || skipped.blockedBy.join(', '),
        verified: false
      });
    }

    // Filtra itens elegíveis cuja leitura inicial falhou (ex.: acesso negado) ou possui tipo não suportado para restauração
    const eligible: typeof plan.items = [];
    for (const item of plan.items.filter((i) => i.willApply)) {
      const readErrChange = item.changes.find((c) => Boolean(c.current.error));
      if (readErrChange) {
        itemsResult.push({
          optimizationId: item.id,
          optimizationName: item.name,
          status: 'skipped',
          reason: `Leitura inicial do Registro falhou (${readErrChange.current.error}); otimização bloqueada para evitar reversão destrutiva.`,
          verified: false
        });
        continue;
      }

      const unsupportedTypeChange = item.changes.find(
        (c) => c.current.exists && c.current.type !== null && !SUPPORTED_REGISTRY_WRITE_TYPES.has(c.current.type)
      );
      if (unsupportedTypeChange) {
        itemsResult.push({
          optimizationId: item.id,
          optimizationName: item.name,
          status: 'skipped',
          reason: `Tipo original do Registro (${unsupportedTypeChange.current.type}) não suportado para restauração segura; otimização bloqueada antes de alterar.`,
          verified: false
        });
        continue;
      }

      eligible.push(item);
    }

    if (eligible.length === 0) {
      return {
        snapshotId: null,
        executedAt: Date.now(),
        items: itemsResult,
        summary: { applied: 0, skipped: itemsResult.length, failed: 0, rolledBack: 0 }
      };
    }

    // 1. Cria snapshot imutável ANTES de qualquer alteração no Registro
    const snapshotEntries: SnapshotOptimizationEntry[] = eligible.map((item) => ({
      optimizationId: item.id,
      optimizationName: item.name,
      revertedAt: null,
      changes: item.changes
        .filter((c) => c.action === 'set')
        .map((c): SnapshotChangeRecord => ({
          change: c.change,
          before: c.current,
          afterExpected: c.change.target,
          revertStrategy: c.revertStrategy === 'restore-value' ? 'restore-value' : 'delete-value'
        }))
    }));

    const snapLabel =
      opts?.label?.trim() ||
      `Backup automático antes de aplicar ${pluralPt(eligible.length, 'otimização', 'otimizações')}`;
    const snapshot = backup.createSnapshot(snapLabel, opts?.sourceProfile ?? null, snapshotEntries);

    // 2. Aplica cada otimização com verificação e rollback em falha parcial
    const writer = this.options.writer;
    for (const entry of snapshotEntries) {
      const appliedChanges: SnapshotChangeRecord[] = [];
      let failedReason: string | null = null;
      let technicalDetails: ApplyItemResult['technicalDetails'];

      for (const ch of entry.changes) {
        const keyPath = ch.change.name
          ? `${ch.change.hive}\\${ch.change.key}\\${ch.change.name}`
          : `${ch.change.hive}\\${ch.change.key} (valor padrão)`;
        const expectedValue = `${String(ch.change.target)} (${ch.change.valueType})`;

        const writeRes = await writer.write(
          ch.change.hive,
          ch.change.key,
          ch.change.name,
          ch.change.valueType,
          ch.change.target
        );
        if (!writeRes.ok) {
          failedReason = writeRes.error ?? 'Falha ao gravar entrada no Registro.';
          technicalDetails = {
            keyPath,
            expectedValue,
            readValue: '(não gravado)',
            rawError: writeRes.error
          };
          break;
        }
        // Verificação imediata pós-aplicação
        const verifyRead = await this.registry.read(ch.change.hive, ch.change.key, ch.change.name);
        if (!valuesMatch(verifyRead, ch.change.target)) {
          failedReason = 'Verificação pós-aplicação falhou: valor lido difere do esperado.';
          technicalDetails = {
            keyPath,
            expectedValue,
            readValue: verifyRead.exists
              ? `${String(verifyRead.value)} (${verifyRead.type ?? 'desconhecido'})`
              : '(valor não encontrado)'
          };
          appliedChanges.push(ch);
          break;
        }
        appliedChanges.push(ch);
      }

      if (failedReason) {
        // Rollback das alterações parciais deste item: só marca como revertido se cada valor for relido e conferido
        let rollbackOk = true;
        for (const rev of [...appliedChanges].reverse()) {
          const r = await this.revertSingleChange(rev);
          if (!r) rollbackOk = false;
        }
        if (appliedChanges.length === 0 || rollbackOk) {
          backup.markOptimizationReverted(snapshot.id, entry.optimizationId);
          itemsResult.push({
            optimizationId: entry.optimizationId,
            optimizationName: entry.optimizationName,
            status: rollbackOk && appliedChanges.length > 0 ? 'rolled-back' : 'failed',
            reason: failedReason,
            technicalDetails,
            verified: false
          });
        } else {
          // Mantém o item ativo no snapshot para permitir nova tentativa de reversão no Histórico
          itemsResult.push({
            optimizationId: entry.optimizationId,
            optimizationName: entry.optimizationName,
            status: 'failed',
            reason: `Alteração parcial: reversão pendente (${failedReason}). Tente reverter novamente pelo Histórico.`,
            technicalDetails,
            verified: false
          });
        }
      } else {
        itemsResult.push({
          optimizationId: entry.optimizationId,
          optimizationName: entry.optimizationName,
          status: 'applied',
          verified: true
        });
      }
    }

    return {
      snapshotId: snapshot.id,
      executedAt: Date.now(),
      items: itemsResult,
      summary: {
        applied: itemsResult.filter((i) => i.status === 'applied').length,
        skipped: itemsResult.filter((i) => i.status === 'skipped').length,
        failed: itemsResult.filter((i) => i.status === 'failed').length,
        rolledBack: itemsResult.filter((i) => i.status === 'rolled-back').length
      }
    };
  }

  /**
   * Reverte um snapshot inteiro ou uma otimização específica dentro dele.
   */
  async revertSnapshot(
    snapshotId: string,
    backup: BackupService,
    onlyOptimizationId?: string
  ): Promise<RevertExecutionReport> {
    if (!this.options.writer) {
      throw new Error('WRITER_UNAVAILABLE: Escritor de Registro não configurado para reversão.');
    }
    const snap = backup.getSnapshot(snapshotId);
    if (!snap) throw new Error(`Snapshot não encontrado: ${snapshotId}`);
    if (!snap.integrityOk) {
      throw new Error('Snapshot falhou na verificação de integridade SHA-256; reversão bloqueada.');
    }

    const targets = onlyOptimizationId
      ? snap.payload.entries.filter((e) => e.optimizationId === onlyOptimizationId)
      : [...snap.payload.entries].reverse();

    const imported = isImportedSnapshot(snap.id, snap.payload);
    const catalogList = Array.from(this.byId.values());
    const results: RevertExecutionReport['items'] = [];

    for (const entry of targets) {
      if (entry.revertedAt !== null) {
        results.push({
          optimizationId: entry.optimizationId,
          optimizationName: entry.optimizationName,
          status: 'already-reverted',
          verified: true
        });
        continue;
      }

      // Revalida snapshots importados (inclusive legados já gravados no banco) contra o catálogo oficial
      if (imported) {
        const check = validateSnapshotEntryAgainstCatalog(entry, catalogList);
        if (!check.allowed) {
          results.push({
            optimizationId: entry.optimizationId,
            optimizationName: entry.optimizationName,
            status: 'failed',
            verified: false,
            reason: check.reason ?? 'Item importado recusado: não corresponde ao catálogo oficial.'
          });
          continue;
        }
      }

      let allOk = true;
      let errMsg: string | undefined;
      for (const ch of [...entry.changes].reverse()) {
        const ok = await this.revertSingleChange(ch);
        if (!ok) {
          allOk = false;
          errMsg = `Falha ao reverter ${ch.change.hive}\\${ch.change.key}\\${ch.change.name}`;
        }
      }

      if (allOk) {
        backup.markOptimizationReverted(snapshotId, entry.optimizationId);
        results.push({
          optimizationId: entry.optimizationId,
          optimizationName: entry.optimizationName,
          status: 'reverted',
          verified: true
        });
      } else {
        results.push({
          optimizationId: entry.optimizationId,
          optimizationName: entry.optimizationName,
          status: 'failed',
          verified: false,
          reason: errMsg
        });
      }
    }

    return {
      snapshotId,
      executedAt: Date.now(),
      items: results,
      summary: {
        reverted: results.filter((r) => r.status === 'reverted').length,
        skipped: results.filter((r) => r.status === 'already-reverted').length,
        failed: results.filter((r) => r.status === 'failed').length
      }
    };
  }

  private async revertSingleChange(ch: SnapshotChangeRecord): Promise<boolean> {
    const writer = this.options.writer;
    if (!writer) return false;
    if (ch.revertStrategy === 'restore-value' && ch.before.exists && ch.before.value !== null) {
      const rawRestoreType = ch.before.type ?? ch.change.valueType;
      if (!SUPPORTED_REGISTRY_WRITE_TYPES.has(rawRestoreType)) {
        return false;
      }
      const restoreType = rawRestoreType as SupportedRegistryWriteType;
      const res = await writer.write(
        ch.change.hive,
        ch.change.key,
        ch.change.name,
        restoreType,
        ch.before.value
      );
      if (!res.ok) return false;
      const check = await this.registry.read(ch.change.hive, ch.change.key, ch.change.name);
      if (check.error) return false;
      if (check.type && check.type !== restoreType) return false;
      return valuesMatch(check, ch.before.value);
    }

    const delRes =
      ch.change.deleteKeyOnRevert && writer.deleteKey
        ? await writer.deleteKey(ch.change.hive, ch.change.key)
        : await writer.deleteValue(ch.change.hive, ch.change.key, ch.change.name);
    if (!delRes.ok) return false;
    const check = await this.registry.read(ch.change.hive, ch.change.key, ch.change.name);
    if (check.error) return false;
    return !check.exists;
  }
}
