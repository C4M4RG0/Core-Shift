import { app, dialog } from 'electron';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { formatReliabilityExport } from '@core/diagnostics/reliability';
import type {
  PickDuplicatesFolderResult,
  PickStorageRootResult,
  SaveFileDialogResult
} from '@shared/types/dialogs';
import type { ReliabilityExportOptions, ReliabilityQuery } from '@shared/types/reliability';
import type { SupportBundleOptions } from '@shared/types/support-bundle';
import type { IpcDeps } from './types';

function showSave(deps: IpcDeps, opts: Electron.SaveDialogOptions) {
  const win = deps.getMainWindow();
  return win ? dialog.showSaveDialog(win, opts) : dialog.showSaveDialog(opts);
}

function showOpen(deps: IpcDeps, opts: Electron.OpenDialogOptions) {
  const win = deps.getMainWindow();
  return win ? dialog.showOpenDialog(win, opts) : dialog.showOpenDialog(opts);
}

export async function exportBackupDialog(deps: IpcDeps, id: string) {
  const json = deps.backup.exportSnapshotJson(id);
  const res = await showSave(deps, {
    title: 'Exportar backup de snapshot do CoreShift',
    defaultPath: `coreshift-backup-${id.slice(0, 14)}.json`,
    filters: [{ name: 'Backup JSON CoreShift', extensions: ['json'] }]
  });
  if (res.canceled || !res.filePath) return { saved: false, path: null };
  await writeFile(res.filePath, json, 'utf8');
  deps.logger.info('backup', `Backup exportado (${id})`);
  return { saved: true, path: res.filePath };
}

export async function importBackupDialog(deps: IpcDeps) {
  const res = await showOpen(deps, {
    title: 'Importar backup validado do CoreShift',
    properties: ['openFile'],
    filters: [{ name: 'Backup JSON CoreShift', extensions: ['json'] }]
  });
  if (res.canceled || !res.filePaths[0]) return { imported: false, snapshot: null };
  const raw = await readFile(res.filePaths[0], 'utf8');
  const snapshot = deps.backup.importSnapshotJson(raw);
  return { imported: true, snapshot };
}

export async function previewReliabilityExport(
  deps: IpcDeps,
  query: ReliabilityQuery,
  options: ReliabilityExportOptions
) {
  const [report, sys] = await Promise.all([
    deps.reliability.query({ ...query, page: 1, pageSize: 100 }),
    deps.hardware.getSystemInfo(false).catch(() => null)
  ]);
  return {
    text: formatReliabilityExport(report, options, sys?.os.computerName ?? null),
    totalGroups: report.totalGroups,
    totalEvents: report.totalEvents
  };
}

export async function saveReliabilityExportDialog(
  deps: IpcDeps,
  query: ReliabilityQuery,
  options: ReliabilityExportOptions
) {
  const { text } = await previewReliabilityExport(deps, query, options);
  const defaultName = `coreshift-confiabilidade-${new Date().toISOString().slice(0, 10)}.md`;
  const res = await showSave(deps, {
    title: 'Exportar resumo da Central de Confiabilidade',
    defaultPath: defaultName,
    filters: [
      { name: 'Markdown', extensions: ['md'] },
      { name: 'Texto', extensions: ['txt'] }
    ]
  });
  if (res.canceled || !res.filePath) return { saved: false, path: null };
  await writeFile(res.filePath, text, 'utf8');
  deps.logger.info('reliability', 'Resumo de confiabilidade exportado pelo usuário');
  return { saved: true, path: res.filePath };
}

export async function exportSupportBundleDialog(deps: IpcDeps, opts: SupportBundleOptions) {
  const preview = await deps.supportBundle.buildPreview(opts);
  const res = await showOpen(deps, {
    title: 'Escolher pasta para salvar o Pacote de Suporte do CoreShift',
    properties: ['openDirectory', 'createDirectory']
  });
  if (res.canceled || !res.filePaths[0]) {
    return { saved: false, directory: null, filesWritten: [] };
  }
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const targetDir = join(res.filePaths[0], `coreshift-suporte-${stamp}`);
  await mkdir(targetDir, { recursive: true });
  const filesWritten: string[] = [];
  for (const f of preview.files) {
    await writeFile(join(targetDir, f.name), f.content, 'utf8');
    filesWritten.push(f.name);
  }
  deps.logger.info('support-bundle', `Pacote de suporte salvo localmente (${filesWritten.length} arquivos)`, {
    redacted: opts.redactSensitiveData,
    redactions: preview.redactionStats.totalRedactions
  });
  return { saved: true, directory: targetDir, filesWritten };
}

export async function exportDeepCleanPreviewDialog(deps: IpcDeps, sessionId: string) {
  const { json, candidateCount } = deps.deepClean.formatSanitizedExport(sessionId);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const res = await showSave(deps, {
    title: 'Exportar prévia sanitizada do Deep Clean — CoreShift',
    defaultPath: join(app.getPath('documents'), `coreshift-deep-clean-preview-${stamp}.json`),
    filters: [{ name: 'JSON (*.json)', extensions: ['json'] }]
  });
  if (res.canceled || !res.filePath) return { saved: false, path: null, candidateCount };
  await mkdir(dirname(res.filePath), { recursive: true });
  await writeFile(res.filePath, json, 'utf8');
  deps.logger.info('deep-clean', `Prévia sanitizada exportada (${candidateCount} candidatos)`);
  return { saved: true, path: res.filePath, candidateCount };
}

export async function importWinapp2Dialog(deps: IpcDeps) {
  const res = await showOpen(deps, {
    title: 'Importar catálogo declarativo Winapp2 (.ini) — CoreShift',
    properties: ['openFile'],
    filters: [{ name: 'Catálogo Winapp2 (*.ini)', extensions: ['ini'] }]
  });
  if (res.canceled || !res.filePaths[0]) {
    return { imported: false, status: deps.deepClean.getExternalCatalogStatus() };
  }
  const filePath = res.filePaths[0];
  const rawIni = await readFile(filePath, 'utf8');
  const status = deps.deepClean.importExternalWinapp2(rawIni, filePath.split(/[\\/]/).pop() ?? 'winapp2.ini');
  return { imported: true, status };
}

export async function pickStorageRootDialog(deps: IpcDeps): Promise<PickStorageRootResult> {
  const res = await showOpen(deps, {
    title: 'Selecionar pasta ou volume para Análise de Armazenamento — CoreShift',
    properties: ['openDirectory']
  });
  if (res.canceled || !res.filePaths[0]) return { selected: false, rootPath: null };
  return { selected: true, rootPath: res.filePaths[0] };
}

export type OpenDialogFn = (opts: Electron.OpenDialogOptions) => Promise<Electron.OpenDialogReturnValue>;

export async function pickDuplicatesFolderDialog(
  deps: IpcDeps,
  openDialogFn?: OpenDialogFn
): Promise<PickDuplicatesFolderResult> {
  const opts: Electron.OpenDialogOptions = {
    title: 'Selecionar pasta para procurar arquivos duplicados',
    properties: ['openDirectory', 'multiSelections']
  };
  const res = openDialogFn ? await openDialogFn(opts) : await showOpen(deps, opts);
  if (res.canceled || !res.filePaths || res.filePaths.length === 0) {
    return { selected: false, paths: [] };
  }
  return { selected: true, paths: res.filePaths };
}

export async function exportStorageAnalysisDialog(deps: IpcDeps, analysisId: string): Promise<SaveFileDialogResult> {
  const { json } = deps.storageAnalyzer.formatSanitizedExport(analysisId);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const res = await showSave(deps, {
    title: 'Exportar Análise de Armazenamento sanitizada — CoreShift',
    defaultPath: join(app.getPath('documents'), `coreshift-storage-analysis-${stamp}.json`),
    filters: [{ name: 'JSON (*.json)', extensions: ['json'] }]
  });
  if (res.canceled || !res.filePath) return { saved: false, path: null };
  await mkdir(dirname(res.filePath), { recursive: true });
  await writeFile(res.filePath, json, 'utf8');
  deps.logger.info('deep-clean', `Análise de armazenamento sanitizada exportada para ${res.filePath}`);
  return { saved: true, path: res.filePath };
}

export async function exportNetworkDialog(deps: IpcDeps, redactSensitive: boolean) {
  const report = await deps.network.getInfo();
  const json = deps.network.formatExportJson(report, redactSensitive);
  const defaultName = `coreshift-network-${new Date().toISOString().slice(0, 10)}.json`;
  const res = await showSave(deps, {
    title: 'Exportar configurações de rede — CoreShift',
    defaultPath: join(app.getPath('documents'), defaultName),
    filters: [{ name: 'JSON', extensions: ['json'] }]
  });
  if (res.canceled || !res.filePath) return { saved: false, path: null };
  await mkdir(dirname(res.filePath), { recursive: true });
  await writeFile(res.filePath, json, 'utf8');
  deps.logger.info('network', `Configurações de rede exportadas para ${res.filePath}`);
  return { saved: true, path: res.filePath };
}

export async function exportMaintenanceLogDialog(deps: IpcDeps) {
  const text = deps.maintenance.exportLogText();
  const defaultName = `coreshift-manutencao-${new Date().toISOString().slice(0, 10)}.txt`;
  const res = await showSave(deps, {
    title: 'Exportar log de Manutenção do Sistema — CoreShift',
    defaultPath: join(app.getPath('documents'), defaultName),
    filters: [{ name: 'Texto', extensions: ['txt'] }]
  });
  if (res.canceled || !res.filePath) return { saved: false, path: null };
  await mkdir(dirname(res.filePath), { recursive: true });
  await writeFile(res.filePath, text, 'utf8');
  deps.logger.info('maintenance', `Log de manutenção exportado para ${res.filePath}`);
  return { saved: true, path: res.filePath };
}

export async function exportDriversLogDialog(deps: IpcDeps) {
  const content = deps.driversCenter.exportScanLog(app.getVersion());
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
  const res = await showSave(deps, {
    title: 'Exportar log de diagnóstico de drivers — CoreShift',
    defaultPath: join(app.getPath('documents'), `coreshift-drivers-${stamp}.log`),
    filters: [{ name: 'Log JSON Lines (.log)', extensions: ['log'] }]
  });
  if (res.canceled || !res.filePath) return { saved: false, path: null };
  await mkdir(dirname(res.filePath), { recursive: true });
  await writeFile(res.filePath, content, 'utf8');
  deps.logger.info('drivers-center', `Log de varredura de drivers exportado para ${res.filePath}`);
  return { saved: true, path: res.filePath };
}
