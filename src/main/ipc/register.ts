import { app, clipboard, shell } from 'electron';
import { existsSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { IPC_EVENTS, IPC_INVOKE } from '@shared/constants/ipc-channels';
import {
  formatApplySummaryPt,
  formatCountSummaryPt,
  formatDeepCleanSummaryPt,
  formatRevertSummaryPt
} from '@shared/lib/plural-pt';
import { assertSafeToOpenInDefaultApp } from '@shared/lib/safe-open-file';
import * as schemas from '@shared/schemas/ipc';
import type { AppInfo, ProcessResourceUsage } from '@shared/types/app';
import { OPTIMIZATION_PROFILES } from '@optimizations/profiles';
import { isAllowedExternalUrl } from '@main/security/policy';
import { createIpcHandle, type IpcDeps } from './handlers/types';
import { buildSystemContext, registerIpcEventSubscriptions } from './handlers/subscriptions';
import {
  exportBackupDialog,
  exportDeepCleanPreviewDialog,
  exportDriversLogDialog,
  exportMaintenanceLogDialog,
  exportNetworkDialog,
  exportStorageAnalysisDialog,
  exportSupportBundleDialog,
  importBackupDialog,
  importWinapp2Dialog,
  pickDuplicatesFolderDialog,
  pickStorageRootDialog,
  previewReliabilityExport,
  saveReliabilityExportDialog
} from './handlers/dialogs';

export type { IpcDeps } from './handlers/types';

export async function handleDuplicatesOpenFile(
  deps: Pick<IpcDeps, 'duplicates'>,
  args: { sessionId: string; filePath: string }
): Promise<{ opened: true }> {
  if (!deps.duplicates.isPathInSession(args.sessionId, args.filePath)) {
    throw new Error('Arquivo fora do resultado da busca atual.');
  }
  assertSafeToOpenInDefaultApp(args.filePath);
  const err = await shell.openPath(args.filePath);
  if (err) throw new Error(err);
  return { opened: true };
}

export function registerIpcHandlers(deps: IpcDeps): void {
  const handle = createIpcHandle(deps);

  // ==================== App, Hardware, Monitoramento e Configurações ====================
  handle(IPC_INVOKE.appInfo, schemas.emptyArgsSchema, (): AppInfo => ({
    name: app.getName(),
    version: app.getVersion(),
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
    isPackaged: app.isPackaged,
    databaseAvailable: deps.db.isAvailable,
    databaseError: deps.db.error,
    userDataPath: app.getPath('userData'),
    autostart: deps.getAutostart(),
    applyEnabled: true
  }));
  handle(IPC_INVOKE.appResourceUsage, schemas.emptyArgsSchema, (): ProcessResourceUsage[] =>
    app.getAppMetrics().map((m) => ({
      pid: m.pid,
      type: m.type,
      cpuPct: Math.round(m.cpu.percentCPUUsage * 10) / 10,
      workingSetKB: Math.round(m.memory.workingSetSize)
    }))
  );
  handle(IPC_INVOKE.appSelfProfile, schemas.emptyArgsSchema, () => deps.selfProfiler.getReport());
  handle(IPC_INVOKE.appSelfProfileReset, schemas.emptyArgsSchema, () => {
    deps.selfProfiler.reset();
    return deps.selfProfiler.getReport();
  });
  handle(IPC_INVOKE.appSetAutostart, schemas.autostartArgsSchema, ({ enabled }) => {
    const applied = deps.setAutostart(enabled);
    deps.logger.info('app', `Inicialização com o Windows alterada para ${applied ? 'ativa' : 'inativa'}`);
    return { autostart: applied };
  });
  handle(IPC_INVOKE.appOpenExternal, schemas.openExternalArgsSchema, async ({ url }) => {
    if (!isAllowedExternalUrl(url)) throw new Error('Domínio não permitido para abertura externa.');
    await shell.openExternal(url);
    return { opened: true };
  });
  handle(IPC_INVOKE.appOpenLogsFolder, schemas.emptyArgsSchema, async () => {
    await shell.openPath(dirname(deps.logFilePath));
    return { opened: true };
  });
  handle(IPC_INVOKE.clipboardWriteText, schemas.clipboardWriteTextArgsSchema, ({ text }) => {
    clipboard.writeText(text);
    return { copied: true };
  });

  handle(IPC_INVOKE.systemInfo, schemas.emptyArgsSchema, () => deps.hardware.getSystemInfo(false));
  handle(IPC_INVOKE.systemRefresh, schemas.emptyArgsSchema, () => deps.hardware.getSystemInfo(true));
  handle(IPC_INVOKE.monitorHistory, schemas.emptyArgsSchema, () => deps.monitor.getHistory());
  handle(IPC_INVOKE.memoryDetails, schemas.emptyArgsSchema, () => deps.hardware.getMemoryDetails());
  handle(IPC_INVOKE.cpuDetails, schemas.emptyArgsSchema, () => deps.hardware.getCpuDetails());
  handle(IPC_INVOKE.settingsGet, schemas.emptyArgsSchema, () => deps.settings.get());
  handle(IPC_INVOKE.settingsUpdate, schemas.settingsPatchSchema, (patch) => {
    const updated = deps.settings.update(patch);
    deps.monitor.configure({ intervalMs: updated.monitorIntervalMs, maxHistory: updated.historyPoints });
    deps.onSettingsChanged();
    const win = deps.getMainWindow();
    if (win && !win.isDestroyed()) win.webContents.send(IPC_EVENTS.settingsChanged, updated);
    deps.logger.info('settings', 'Preferências atualizadas', patch);
    return updated;
  });

  // ==================== Otimizações, Backup e Histórico ====================
  handle(IPC_INVOKE.optimizationsList, schemas.emptyArgsSchema, () => deps.engine.list());
  handle(IPC_INVOKE.optimizationsProfiles, schemas.emptyArgsSchema, () => OPTIMIZATION_PROFILES);
  handle(IPC_INVOKE.optimizationsDetect, schemas.detectArgsSchema, async (args) => {
    const results = await deps.engine.detectMany(args?.ids, await buildSystemContext(deps));
    deps.db.recordOperation({
      id: `det-${Date.now()}`,
      ts: Date.now(),
      kind: 'detection',
      optimizationIds: results.map((r) => r.id),
      summary: `Detecção concluída (${results.length} itens avaliados)`
    });
    return results;
  });
  handle(IPC_INVOKE.optimizationsSimulate, schemas.simulateArgsSchema, async ({ ids }) => {
    const plan = await deps.engine.simulate(ids, await buildSystemContext(deps));
    deps.db.recordOperation({
      id: plan.id,
      ts: plan.createdAt,
      kind: 'simulation',
      optimizationIds: ids,
      summary: `Simulação: ${plan.summary.willApply} aplicáveis, ${plan.summary.skipped} ignoradas`
    });
    deps.logger.info('optimization', `Simulação gerada (${plan.id})`, plan.summary);
    return plan;
  });
  handle(IPC_INVOKE.optimizationsApply, schemas.applyArgsSchema, async ({ ids, label, sourceProfile }) => {
    const report = await deps.activeOps.track('Aplicação de otimizações', async () =>
      deps.engine.apply(ids, await buildSystemContext(deps), deps.backup, { label, sourceProfile })
    );
    deps.db.recordOperation({
      id: report.snapshotId ?? `app-${Date.now()}`,
      ts: report.executedAt,
      kind: 'apply',
      optimizationIds: ids,
      summary: `Aplicação: ${formatApplySummaryPt(report.summary)}`
    });
    deps.logger.info('optimization', 'Aplicação concluída', report.summary);
    return report;
  });

  handle(IPC_INVOKE.backupList, schemas.emptyArgsSchema, () => deps.backup.listSnapshots(100));
  handle(IPC_INVOKE.backupGet, schemas.backupGetArgsSchema, ({ id }) => deps.backup.getSnapshot(id));
  handle(IPC_INVOKE.backupCompare, schemas.backupGetArgsSchema, ({ id }) =>
    deps.backup.compareWithCurrent(id, deps.registryReader)
  );
  handle(IPC_INVOKE.backupRevert, schemas.backupRevertArgsSchema, async ({ snapshotId, optimizationId }) => {
    const report = await deps.activeOps.track('Reversão de otimizações', () =>
      deps.engine.revertSnapshot(snapshotId, deps.backup, optimizationId)
    );
    deps.db.recordOperation({
      id: `rev-${Date.now()}`,
      ts: report.executedAt,
      kind: 'revert',
      optimizationIds: report.items.map((i) => i.optimizationId),
      summary: `Reversão (${snapshotId.slice(0, 14)}): ${formatRevertSummaryPt(report.summary)}`
    });
    deps.logger.info('backup', `Reversão concluída para ${snapshotId}`, report.summary);
    return report;
  });
  handle(IPC_INVOKE.backupExport, schemas.backupGetArgsSchema, ({ id }) => exportBackupDialog(deps, id));
  handle(IPC_INVOKE.backupImport, schemas.emptyArgsSchema, () => importBackupDialog(deps));
  handle(IPC_INVOKE.logsList, schemas.logsListArgsSchema, (a) => deps.db.listLogs(a?.limit ?? 200, a?.level));
  handle(IPC_INVOKE.operationsList, schemas.operationsListArgsSchema, (a) => deps.db.listOperations(a?.limit ?? 100));

  // ==================== Diagnóstico Proativo ====================
  handle(IPC_INVOKE.reliabilityQuery, schemas.reliabilityQuerySchema, (a) => deps.reliability.query(a));
  handle(IPC_INVOKE.reliabilityExportPreview, schemas.reliabilityExportArgsSchema, ({ query, options }) =>
    previewReliabilityExport(deps, query, options)
  );
  handle(IPC_INVOKE.reliabilityExportSave, schemas.reliabilityExportArgsSchema, ({ query, options }) =>
    saveReliabilityExportDialog(deps, query, options)
  );
  handle(IPC_INVOKE.inventoryCapture, schemas.inventoryCaptureArgsSchema, (a) => deps.inventory.captureManual(a?.label));
  handle(IPC_INVOKE.inventoryList, schemas.inventoryListArgsSchema, (a) => deps.inventory.listCaptures(a?.limit ?? 50));
  handle(IPC_INVOKE.inventoryCompare, schemas.inventoryCompareArgsSchema, ({ fromId, toId }) => deps.inventory.compare(fromId, toId));
  handle(IPC_INVOKE.inventoryDelete, schemas.inventoryDeleteArgsSchema, ({ id }) => ({ deleted: deps.inventory.deleteCapture(id) }));
  handle(IPC_INVOKE.updatesDriversQuery, schemas.updatesDriversQueryArgsSchema, (a) => deps.updatesDrivers.query(a));
  handle(IPC_INVOKE.updatesDriversCompare, schemas.inventoryCompareArgsSchema, ({ fromId, toId }) =>
    deps.updatesDrivers.compareCaptureDrivers(fromId, toId)
  );
  handle(IPC_INVOKE.batterySleepQuery, schemas.batterySleepQueryArgsSchema, (a) => deps.batterySleep.query(a?.days ?? 14));
  handle(IPC_INVOKE.alertsList, schemas.emptyArgsSchema, () => deps.alerts.getSnapshot());
  handle(IPC_INVOKE.alertsSaveRule, schemas.alertRuleInputSchema, (i) => deps.alerts.saveRule(i));
  handle(IPC_INVOKE.alertsToggleRule, schemas.alertToggleArgsSchema, ({ id, enabled }) => deps.alerts.toggleRule(id, enabled));
  handle(IPC_INVOKE.alertsDeleteRule, schemas.alertDeleteArgsSchema, ({ id }) => ({ deleted: deps.alerts.deleteRule(id) }));
  handle(IPC_INVOKE.alertsClearEvents, schemas.emptyArgsSchema, () => {
    deps.alerts.clearEvents();
    return { cleared: true };
  });
  handle(IPC_INVOKE.protectionsCheck, schemas.emptyArgsSchema, () => deps.protections.check());
  handle(IPC_INVOKE.protectionsOpenSettings, schemas.openWindowsSettingsArgsSchema, async ({ uri }) => {
    await shell.openExternal(uri);
    return { opened: true };
  });
  handle(IPC_INVOKE.supportBundlePreview, schemas.supportBundleOptionsSchema, (o) => deps.supportBundle.buildPreview(o));
  handle(IPC_INVOKE.supportBundleExport, schemas.supportBundleOptionsSchema, (o) => exportSupportBundleDialog(deps, o));

  // ==================== Gerenciamento do Windows, Deep Clean e Armazenamento ====================
  handle(IPC_INVOKE.processesList, schemas.emptyArgsSchema, () => deps.processes.list(250));
  handle(IPC_INVOKE.processesTerminate, schemas.processTerminateArgsSchema, ({ pid, name, executablePath, startTimeIso }) =>
    deps.processes.terminate(pid, name, { executablePath, startTimeIso })
  );
  handle(IPC_INVOKE.servicesList, schemas.emptyArgsSchema, () => deps.services.list());
  handle(IPC_INVOKE.servicesControl, schemas.serviceControlArgsSchema, ({ name, action }) => deps.services.control(name, action));
  handle(IPC_INVOKE.servicesRestoreMode, schemas.serviceRestoreModeArgsSchema, ({ name }) =>
    deps.services.restorePreviousStartMode(name)
  );
  handle(IPC_INVOKE.startupList, schemas.emptyArgsSchema, () => deps.startup.list());
  handle(IPC_INVOKE.startupToggle, schemas.startupToggleArgsSchema, ({ name, origin, enabled }) =>
    deps.startup.setEnabled(name, origin, enabled)
  );
  handle(IPC_INVOKE.appsList, schemas.emptyArgsSchema, () => deps.apps.list());
  handle(IPC_INVOKE.appsResolveIcon, schemas.appResolveIconArgsSchema, async ({ id }) => ({ dataUrl: await deps.apps.resolveIcon(id) }));
  handle(IPC_INVOKE.appsRemoveAppx, schemas.appRemoveAppxArgsSchema, ({ name, packageFullName }) =>
    deps.apps.removeAppx(name, packageFullName)
  );
  handle(IPC_INVOKE.debloatInventory, schemas.emptyArgsSchema, () => deps.apps.getDebloatInventory());
  handle(IPC_INVOKE.debloatQueueState, schemas.emptyArgsSchema, () => deps.apps.getDebloatQueueState());
  handle(IPC_INVOKE.debloatBatchStopAfterCurrent, schemas.emptyArgsSchema, () => deps.apps.stopDebloatBatchAfterCurrent());
  handle(IPC_INVOKE.debloatRemoveElevated, schemas.debloatRemoveElevatedArgsSchema, async ({ scope, name, targetId }) => {
    const res = await deps.apps.removeElevatedDebloatItem(scope, name, targetId);
    deps.db.recordOperation({
      id: `debloat-elev-${Date.now()}`,
      ts: Date.now(),
      kind: 'apply',
      optimizationIds: [`debloat:${scope}:${targetId}`],
      summary: `Debloat elevado (${scope}): ${name} (${targetId})${res.rebootRequired ? ' — reinicialização pendente' : ''}`
    });
    return res;
  });
  handle(IPC_INVOKE.debloatBatchStart, schemas.debloatBatchStartArgsSchema, ({ targets }) =>
    deps.apps.startDebloatBatch(targets, (finalState) => {
      const removed = finalState.items.filter((i) => i.status === 'removed');
      const failed = finalState.items.filter((i) => i.status === 'failed');
      const blocked = finalState.items.filter((i) => i.status === 'blocked-protected');
      const skipped = finalState.items.filter((i) => i.status === 'not-started');
      deps.db.recordOperation({
        id: finalState.runId ?? `debloat-${Date.now()}`,
        ts: finalState.finishedAt ?? Date.now(),
        kind: 'apply',
        optimizationIds: removed.map((i) => `debloat:${i.name}`),
        summary: `Debloat seletivo (usuário atual): ${formatCountSummaryPt(
          [
            { count: removed.length, singular: 'removido', plural: 'removidos' },
            { count: failed.length, singular: 'falha', plural: 'falhas' },
            { count: blocked.length, singular: 'protegido', plural: 'protegidos' },
            { count: skipped.length, singular: 'não iniciado', plural: 'não iniciados' }
          ],
          'nenhum pacote processado'
        )}.`
      });
    })
  );

  handle(IPC_INVOKE.debloatSnapshotsList, schemas.emptyArgsSchema, () => deps.debloatSnapshots.listSnapshots(100));
  handle(IPC_INVOKE.debloatSnapshotsGet, schemas.debloatSnapshotIdArgsSchema, ({ id }) =>
    deps.debloatSnapshots.getSnapshot(id)
  );
  handle(IPC_INVOKE.debloatSnapshotsCompare, schemas.debloatSnapshotIdArgsSchema, ({ id }) =>
    deps.debloatRestore.compareSnapshot(id)
  );
  handle(IPC_INVOKE.debloatSnapshotsRestoreState, schemas.emptyArgsSchema, () =>
    deps.debloatRestore.getQueueState()
  );
  handle(IPC_INVOKE.debloatSnapshotsRestoreStop, schemas.emptyArgsSchema, () =>
    deps.debloatRestore.stopAfterCurrent()
  );
  handle(IPC_INVOKE.debloatSnapshotsRestore, schemas.debloatSnapshotRestoreArgsSchema, (args) =>
    deps.debloatRestore.startRestore(args, (finalState) => {
      const restored = finalState.items.filter(
        (i) => i.status === 'restored' || i.status === 'restored-reboot-required'
      );
      const failed = finalState.items.filter((i) => i.status === 'failed');
      const already = finalState.items.filter((i) => i.status === 'already-present');
      const skipped = finalState.items.filter((i) => i.status === 'not-started');
      deps.db.recordOperation({
        id: finalState.runId ?? `debloat-restore-${Date.now()}`,
        ts: finalState.finishedAt ?? Date.now(),
        kind: 'revert',
        optimizationIds: restored.map((i) => `debloat-restore:${i.itemId}`),
        summary: `Restauração do Debloat: ${formatCountSummaryPt(
          [
            { count: restored.length, singular: 'restaurado', plural: 'restaurados' },
            { count: already.length, singular: 'já presente', plural: 'já presentes' },
            { count: failed.length, singular: 'falha', plural: 'falhas' },
            { count: skipped.length, singular: 'não iniciado', plural: 'não iniciados' }
          ],
          'nenhum item processado'
        )}.`
      });
    })
  );

  handle(IPC_INVOKE.cleanupScan, schemas.emptyArgsSchema, () => deps.cleanup.scan());
  handle(IPC_INVOKE.cleanupPreparePlan, schemas.cleanupPreparePlanArgsSchema, (a) => deps.cleanup.preparePlan(a));
  handle(IPC_INVOKE.cleanupExecute, schemas.cleanupExecuteArgsSchema, (a) =>
    // Só a execução gera aviso ao fechar; por categorias, apenas prepara a prévia
    'planId' in a
      ? deps.activeOps.track('Limpeza de arquivos temporários', () => deps.cleanup.executePlan(a.planId, a.confirmed))
      : deps.cleanup.execute(a.categories)
  );

  handle(IPC_INVOKE.deepCleanCatalog, schemas.emptyArgsSchema, () => deps.deepClean.getCatalog());
  handle(IPC_INVOKE.deepCleanVolumes, schemas.emptyArgsSchema, () => deps.deepClean.listVolumes());
  handle(IPC_INVOKE.deepCleanScanStart, schemas.deepCleanScanStartArgsSchema, (a) =>
    deps.deepClean.startScan({ mode: a?.mode ?? 'quick', ruleIds: a?.ruleIds, volumeIds: a?.volumeIds })
  );
  handle(IPC_INVOKE.deepCleanScanCancel, schemas.deepCleanSessionIdArgsSchema, ({ sessionId }) => deps.deepClean.cancelScan(sessionId));
  handle(IPC_INVOKE.deepCleanScanStatus, schemas.deepCleanSessionIdArgsSchema, ({ sessionId }) => deps.deepClean.getStatus(sessionId));
  handle(IPC_INVOKE.deepCleanScanPage, schemas.deepCleanScanPageArgsSchema, (r) => deps.deepClean.getPage(r));
  handle(IPC_INVOKE.deepCleanEligibleIds, schemas.deepCleanEligibleIdsArgsSchema, (r) => deps.deepClean.getEligibleSafeIds(r));
  handle(IPC_INVOKE.deepCleanSelectionSummary, schemas.deepCleanSelectionSummaryArgsSchema, (r) => deps.deepClean.summarizeSelection(r));
  handle(IPC_INVOKE.deepCleanExportPreview, schemas.deepCleanSessionIdArgsSchema, ({ sessionId }) =>
    exportDeepCleanPreviewDialog(deps, sessionId)
  );
  handle(IPC_INVOKE.deepCleanPlanCreate, schemas.deepCleanPlanCreateArgsSchema, ({ sessionId, candidateIds }) =>
    deps.deepClean.createExecutionPlan(sessionId, candidateIds)
  );
  handle(
    IPC_INVOKE.deepCleanPlanExecute,
    schemas.deepCleanPlanExecuteArgsSchema,
    ({ planId, useQuarantine, confirmedIrreversible, confirmedElevatedRisk, confirmedPlanDigest }) =>
      deps.deepClean.executePlan(
        planId,
        { useQuarantine, confirmedIrreversible, confirmedElevatedRisk, confirmedPlanDigest },
        (report) => {
          deps.db.recordOperation({
            id: report.planId,
            ts: report.finishedAt ?? Date.now(),
            kind: 'apply',
            optimizationIds: [`deep-clean:${useQuarantine ? 'quarantine' : 'delete'}`],
            summary: `Deep Clean (${useQuarantine ? 'quarentena' : 'exclusão'}): ${formatDeepCleanSummaryPt(report.counts)}`
          });
        }
      )
  );
  handle(IPC_INVOKE.deepCleanPlanStopAfterCurrent, schemas.deepCleanPlanIdArgsSchema, ({ planId }) =>
    deps.deepClean.stopPlanAfterCurrent(planId)
  );
  handle(IPC_INVOKE.deepCleanQuarantineList, schemas.deepCleanQuarantineListArgsSchema, (a) =>
    deps.deepClean.listQuarantine(a?.page, a?.pageSize)
  );
  handle(IPC_INVOKE.deepCleanQuarantineOrphans, schemas.emptyArgsSchema, () => deps.deepClean.listQuarantineOrphans());
  handle(IPC_INVOKE.deepCleanQuarantineRestore, schemas.deepCleanQuarantineRestoreArgsSchema, ({ id, overwrite }) =>
    deps.deepClean.restoreQuarantineItem(id, overwrite)
  );
  handle(IPC_INVOKE.deepCleanQuarantinePurge, schemas.deepCleanQuarantinePurgeArgsSchema, ({ id }) =>
    deps.deepClean.purgeQuarantineItem(id)
  );
  handle(IPC_INVOKE.deepCleanQuarantinePurgeAll, schemas.deepCleanQuarantinePurgeAllArgsSchema, () =>
    deps.deepClean.purgeAllQuarantineItems()
  );
  handle(IPC_INVOKE.deepCleanWindowsOfficialStatus, schemas.emptyArgsSchema, () => deps.windowsOfficialClean.getDiagnostics());
  handle(IPC_INVOKE.deepCleanWindowsOfficialRun, schemas.deepCleanWindowsOfficialRunArgsSchema, async ({ actionId, confirmedIrreversible }) => {
    const res = await deps.windowsOfficialClean.runAction(actionId, confirmedIrreversible);
    deps.db.recordOperation({
      id: `dc-win-${Date.now()}`,
      ts: res.executedAt,
      kind: 'apply',
      optimizationIds: [`deep-clean:official:${actionId}`],
      summary: `Deep Clean oficial (${actionId}): ${res.summary}`
    });
    return res;
  });
  handle(IPC_INVOKE.deepCleanExternalStatus, schemas.emptyArgsSchema, () => deps.deepClean.getExternalCatalogStatus());
  handle(IPC_INVOKE.deepCleanExternalToggle, schemas.deepCleanExternalToggleArgsSchema, ({ enabled }) =>
    deps.deepClean.setExternalCatalogEnabled(enabled)
  );
  handle(IPC_INVOKE.deepCleanExternalImport, schemas.emptyArgsSchema, () => importWinapp2Dialog(deps));

  handle(IPC_INVOKE.storageAnalysisPickRoot, schemas.emptyArgsSchema, () => pickStorageRootDialog(deps));
  handle(IPC_INVOKE.storageAnalysisStart, schemas.storageAnalysisStartArgsSchema, (a) => deps.storageAnalyzer.startAnalysis(a));
  handle(IPC_INVOKE.storageAnalysisCancel, schemas.storageAnalysisIdArgsSchema, ({ analysisId }) => deps.storageAnalyzer.cancelAnalysis(analysisId));
  handle(IPC_INVOKE.storageAnalysisStatus, schemas.storageAnalysisIdArgsSchema, ({ analysisId }) => deps.storageAnalyzer.getStatus(analysisId));
  handle(IPC_INVOKE.storageAnalysisExport, schemas.storageAnalysisIdArgsSchema, ({ analysisId }) =>
    exportStorageAnalysisDialog(deps, analysisId)
  );

  handle(IPC_INVOKE.duplicatesPickFolder, schemas.emptyArgsSchema, () => pickDuplicatesFolderDialog(deps));
  handle(IPC_INVOKE.duplicatesCheckFolders, schemas.duplicatesCheckFoldersArgsSchema, ({ paths }) => {
    const existing: string[] = [];
    const missing: string[] = [];
    for (const raw of paths) {
      try {
        const resolved = resolve(raw);
        if (existsSync(resolved) && statSync(resolved).isDirectory()) {
          existing.push(raw);
        } else {
          missing.push(raw);
        }
      } catch {
        missing.push(raw);
      }
    }
    return { existing, missing };
  });
  handle(IPC_INVOKE.duplicatesStart, schemas.duplicatesStartArgsSchema, (config) =>
    deps.duplicates.startScan(config)
  );
  handle(IPC_INVOKE.duplicatesCancel, schemas.duplicatesSessionArgsSchema, (args) => ({
    cancelled: deps.duplicates.cancelScan(args?.sessionId)
  }));
  handle(IPC_INVOKE.duplicatesStatus, schemas.duplicatesSessionArgsSchema, (args) =>
    deps.duplicates.getStatus(args?.sessionId)
  );
  handle(IPC_INVOKE.duplicatesPage, schemas.duplicatesPageArgsSchema, (req) =>
    deps.duplicates.getPage(req)
  );
  handle(IPC_INVOKE.duplicatesThumbnail, schemas.duplicatesThumbnailArgsSchema, ({ sessionId, filePath, size }) =>
    deps.duplicateThumbnails.getThumbnail(sessionId, filePath, size)
  );
  handle(IPC_INVOKE.duplicatesOpenFile, schemas.duplicatesFileActionArgsSchema, (args) =>
    handleDuplicatesOpenFile(deps, args)
  );
  handle(IPC_INVOKE.duplicatesShowInFolder, schemas.duplicatesFileActionArgsSchema, ({ sessionId, filePath }) => {
    if (!deps.duplicates.isPathInSession(sessionId, filePath)) {
      throw new Error('Arquivo fora do resultado da busca atual.');
    }
    shell.showItemInFolder(filePath);
    return { shown: true };
  });
  handle(IPC_INVOKE.duplicatesRemovalPreview, schemas.duplicatesRemovalPreviewArgsSchema, ({ sessionId, fileIds }) =>
    deps.duplicatesRemoval.previewRemoval(sessionId, fileIds)
  );
  handle(IPC_INVOKE.duplicatesRemove, schemas.duplicatesRemoveArgsSchema, (args) =>
    deps.duplicatesRemoval.removeSelected(args)
  );
  handle(IPC_INVOKE.duplicatesRemovalsList, schemas.emptyArgsSchema, () =>
    deps.duplicatesRemoval.listBatches(100)
  );
  handle(IPC_INVOKE.duplicatesRemovalsGet, schemas.duplicatesRemovalBatchIdArgsSchema, ({ id }) =>
    deps.duplicatesRemoval.getBatch(id)
  );
  handle(IPC_INVOKE.duplicatesRemovalsRestore, schemas.duplicatesRemovalRestoreArgsSchema, ({ batchId, itemId, overwrite }) =>
    deps.duplicatesRemoval.restoreItem(batchId, itemId, Boolean(overwrite))
  );

  // ==================== Gaming, Rede, Ferramentas, Benchmarks, WinGet e Drivers ====================
  handle(IPC_INVOKE.gamingStatus, schemas.emptyArgsSchema, () => deps.gaming.getStatus());
  handle(IPC_INVOKE.gamingSetPowerPlan, schemas.gamingSetPowerPlanArgsSchema, async ({ guid }) => {
    const res = await deps.gaming.setPowerPlan(guid);
    if (res.ok) deps.hardware.invalidatePowerPlanCache();
    return res;
  });
  handle(IPC_INVOKE.gamingRestorePowerPlan, schemas.emptyArgsSchema, async () => {
    const res = await deps.gaming.restorePreviousPowerPlan();
    if (res.ok) deps.hardware.invalidatePowerPlanCache();
    return res;
  });
  handle(IPC_INVOKE.gamingSaveProfile, schemas.gamingSaveProfileArgsSchema, (i) => deps.gaming.saveGameProfile(i));
  handle(IPC_INVOKE.gamingDeleteProfile, schemas.gamingDeleteProfileArgsSchema, ({ gameId, restoreGpuPreference }) =>
    deps.gaming.deleteGameProfile(gameId, restoreGpuPreference ?? true)
  );

  handle(IPC_INVOKE.networkInfo, schemas.emptyArgsSchema, () => deps.network.getInfo());
  handle(IPC_INVOKE.networkPing, schemas.networkPingArgsSchema, ({ target, count }) => deps.network.pingTest(target, count));
  handle(IPC_INVOKE.networkFlushDns, schemas.emptyArgsSchema, () => deps.network.flushDns());
  handle(IPC_INVOKE.networkExport, schemas.networkExportArgsSchema, (a) => exportNetworkDialog(deps, a?.redactSensitive ?? true));

  handle(IPC_INVOKE.toolsOpenUri, schemas.toolsOpenUriArgsSchema, async ({ uri }) => {
    await shell.openExternal(uri);
    return { opened: true };
  });
  handle(IPC_INVOKE.toolsCheckTrim, schemas.emptyArgsSchema, () => deps.tools.checkTrim());
  handle(IPC_INVOKE.toolsIntegrityCheck, schemas.toolsIntegrityCheckArgsSchema, ({ kind }) => deps.tools.runIntegrityCheck(kind));
  handle(IPC_INVOKE.toolsRestartExplorer, schemas.toolsRestartExplorerArgsSchema, () => deps.tools.restartExplorer());

  handle(IPC_INVOKE.benchmarksList, schemas.emptyArgsSchema, () => deps.benchmarks.listRuns(50));
  handle(IPC_INVOKE.benchmarksRun, schemas.benchmarksRunArgsSchema, ({ kind, label }) => deps.benchmarks.runBenchmark(kind, label));
  handle(IPC_INVOKE.benchmarksDelete, schemas.benchmarksDeleteArgsSchema, ({ id }) => ({ deleted: deps.benchmarks.deleteRun(id) }));

  handle(IPC_INVOKE.essentialsCatalog, schemas.emptyArgsSchema, () => deps.essentials.getCatalogStatus());
  handle(IPC_INVOKE.essentialsQueueState, schemas.emptyArgsSchema, () => deps.essentials.getQueueState());
  handle(IPC_INVOKE.essentialsStart, schemas.essentialsStartArgsSchema, ({ ids, confirmed }) => deps.essentials.startQueue(ids, confirmed));
  handle(IPC_INVOKE.essentialsStopAfterCurrent, schemas.emptyArgsSchema, () => deps.essentials.requestStopAfterCurrent());

  handle(IPC_INVOKE.gpuDriversStatus, schemas.gpuDriversStatusArgsSchema, (a) => deps.gpuDrivers.getStatus(Boolean(a?.forceRefresh)));
  handle(IPC_INVOKE.gpuDriversJobState, schemas.emptyArgsSchema, () => deps.gpuDrivers.getJobState());
  handle(IPC_INVOKE.gpuDriversStartOffer, schemas.gpuDriversStartOfferArgsSchema, ({ gpuId, offerId, confirmed }) =>
    deps.gpuDrivers.startOffer(gpuId, offerId, confirmed)
  );

  handle(IPC_INVOKE.appUpdatesScan, schemas.emptyArgsSchema, () => deps.appUpdates.scanUpgrades());
  handle(IPC_INVOKE.appUpdatesQueueState, schemas.emptyArgsSchema, () => deps.appUpdates.getQueueState());
  handle(IPC_INVOKE.appUpdatesStart, schemas.appUpdatesStartArgsSchema, ({ offerTokens, confirmed }) =>
    deps.appUpdates.startQueue(offerTokens, confirmed)
  );
  handle(IPC_INVOKE.appUpdatesStopAfterCurrent, schemas.emptyArgsSchema, () => deps.appUpdates.requestStopAfterCurrent());

  handle(IPC_INVOKE.maintenanceEnv, schemas.emptyArgsSchema, () => deps.maintenance.getEnvironmentInfo());
  handle(IPC_INVOKE.maintenancePrepareTempPlan, schemas.maintenancePrepareTempPlanArgsSchema, (a) =>
    deps.maintenance.prepareTempCleanupPlan(a.tempScopes, a.scanId)
  );
  handle(IPC_INVOKE.maintenanceQueueState, schemas.emptyArgsSchema, () => deps.maintenance.getQueueState());
  handle(IPC_INVOKE.maintenanceStart, schemas.maintenanceStartArgsSchema, (r) => deps.maintenance.startMaintenance(r));
  handle(IPC_INVOKE.maintenanceStopAfterCurrent, schemas.emptyArgsSchema, () => deps.maintenance.requestStopAfterCurrent());
  handle(IPC_INVOKE.maintenanceExportLog, schemas.emptyArgsSchema, () => exportMaintenanceLogDialog(deps));
  handle(IPC_INVOKE.maintenanceHistory, schemas.maintenanceHistoryArgsSchema, (a) =>
    deps.maintenance.listHistory(a?.limit ?? 100)
  );
  handle(IPC_INVOKE.maintenanceUnknownCount, schemas.emptyArgsSchema, () => ({
    count: deps.maintenance.getUnacknowledgedUnknownCount()
  }));
  handle(IPC_INVOKE.maintenanceAcknowledgeUnknown, schemas.emptyArgsSchema, () =>
    deps.maintenance.acknowledgeUnknownResults()
  );

  handle(IPC_INVOKE.driversCenterScan, schemas.driversCenterScanArgsSchema, (a) => deps.driversCenter.scan(a));
  handle(IPC_INVOKE.driversCenterCancelDiscovery, schemas.emptyArgsSchema, () => deps.driversCenter.cancelDiscovery());
  handle(IPC_INVOKE.driversCenterQueueState, schemas.emptyArgsSchema, () => deps.driversCenter.getQueueState());
  handle(IPC_INVOKE.driversCenterStart, schemas.driversCenterStartArgsSchema, (r) => deps.driversCenter.startQueue(r));
  handle(IPC_INVOKE.driversCenterStopAfterCurrent, schemas.emptyArgsSchema, () => deps.driversCenter.requestStopAfterCurrent());
  handle(IPC_INVOKE.driversCenterConfirmModel, schemas.driversCenterConfirmModelArgsSchema, ({ instanceId, modelId }) =>
    deps.driversCenter.confirmDeviceModel(instanceId, modelId)
  );
  handle(IPC_INVOKE.driversCenterConfirmBoardRevision, schemas.driversCenterConfirmBoardRevisionArgsSchema, ({ revision }) =>
    deps.driversCenter.confirmBoardRevision(revision)
  );
  handle(IPC_INVOKE.driversCenterExportLog, schemas.emptyArgsSchema, () => exportDriversLogDialog(deps));
  handle(IPC_INVOKE.driversCenterIgnoreVersion, schemas.driversCenterDeviceOfferArgsSchema, ({ deviceId, offerId }) =>
    deps.driversCenter.ignoreOfferVersion(deviceId, offerId)
  );
  handle(IPC_INVOKE.driversCenterUnignoreVersion, schemas.driversCenterDeviceOfferArgsSchema, ({ deviceId, offerId }) =>
    deps.driversCenter.unignoreOfferVersion(deviceId, offerId)
  );
  handle(IPC_INVOKE.driversCenterOpenOfferUrl, schemas.driversCenterDeviceOfferArgsSchema, ({ deviceId, offerId }) =>
    deps.driversCenter.openOfferUrl(deviceId, offerId)
  );
  handle(IPC_INVOKE.driversCenterListBackups, schemas.emptyArgsSchema, () => deps.driversCenter.listBackups());
  handle(IPC_INVOKE.driversCenterOpenBackup, schemas.driversCenterBackupIdArgsSchema, async ({ backupId }) => {
    const rec = deps.driversCenter.getBackupRecord(backupId);
    if (!rec) return { opened: false, path: null };
    const err = await shell.openPath(rec.backupPath);
    return { opened: err === '', path: rec.backupPath };
  });
  handle(IPC_INVOKE.driversCenterRemoveBackup, schemas.driversCenterRemoveBackupArgsSchema, ({ backupId, confirmed, confirmOriginal }) =>
    deps.driversCenter.removeBackup(backupId, confirmed, { confirmOriginal })
  );

  registerIpcEventSubscriptions(deps);
}
