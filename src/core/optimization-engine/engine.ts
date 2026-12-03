import { randomUUID } from 'node:crypto';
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
import { valuesMatch, type RegistryReader } from './registry-reader';

export class OptimizationEngine {
  private readonly byId = new Map<string, OptimizationDefinition>();

  constructor(
    definitions: readonly OptimizationDefinition[],
    private readonly registry: RegistryReader,
    private readonly options: { allowApply?: boolean } = {}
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
      applyAvailable: Boolean(this.options.allowApply),
      applyUnavailableReason: this.options.allowApply
        ? undefined
        : 'Na versão 0.1.0 o motor opera apenas em detecção e simulação. A aplicação real será liberada na v0.2.0 junto ao módulo obrigatório de Backup e Restauração.'
    };
  }

  async apply(): Promise<never> {
    throw new Error(
      'APPLY_DISABLED_IN_V01: A aplicação real de otimizações está bloqueada na v0.1.0 até a implementação do módulo de Backup e Restauração (v0.2.0).'
    );
  }
}
