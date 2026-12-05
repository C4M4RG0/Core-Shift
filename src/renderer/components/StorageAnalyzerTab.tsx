import { useEffect, useState } from 'react';
import {
  Copy,
  Download,
  FileArchive,
  FolderOpen,
  FolderTree,
  HardDrive,
  Loader2,
  StopCircle
} from 'lucide-react';
import type { StorageAnalysisReport, StorageFileCategory } from '@shared/types/deep-clean';
import { formatBytes } from '@renderer/lib/format';

const CAT_LABELS: Record<StorageFileCategory, string> = {
  videos: 'Vídeos',
  images: 'Imagens',
  audio: 'Áudio',
  documents: 'Documentos',
  'archives-installers': 'Compactados e instaladores',
  'temp-logs': 'Temporários e logs',
  'code-data': 'Código e dados',
  other: 'Outros'
};

type SubView = 'dirs' | 'largest' | 'duplicates' | 'archives' | 'empty' | 'distribution';

export function StorageAnalyzerTab() {
  const [rootPath, setRootPath] = useState<string>('');
  const [olderThanDays, setOlderThanDays] = useState<number>(0);
  const [includeDuplicates, setIncludeDuplicates] = useState<boolean>(true);
  const [report, setReport] = useState<StorageAnalysisReport | null>(null);
  const [subView, setSubView] = useState<SubView>('dirs');
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const unsub = window.coreshift.deepClean.onStorageAnalysisProgress((rep) => {
      setReport(rep);
    });
    return unsub;
  }, []);

  const handlePickRoot = async () => {
    setError(null);
    try {
      const res = await window.coreshift.deepClean.pickStorageRoot();
      if (res.selected && res.rootPath) {
        setRootPath(res.rootPath);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleStart = async () => {
    if (!rootPath) return;
    setError(null);
    setInfoMsg(null);
    try {
      const rep = await window.coreshift.deepClean.startStorageAnalysis({
        rootPath,
        olderThanDays: olderThanDays > 0 ? olderThanDays : undefined,
        includeDuplicates
      });
      setReport(rep);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleCancel = async () => {
    if (!report) return;
    try {
      const rep = await window.coreshift.deepClean.cancelStorageAnalysis(report.analysisId);
      if (rep) setReport(rep);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleExport = async () => {
    if (!report) return;
    setError(null);
    setInfoMsg(null);
    try {
      const res = await window.coreshift.deepClean.exportStorageAnalysis(report.analysisId);
      if (res.saved && res.path) {
        setInfoMsg(`Análise sanitizada exportada para ${res.path}.`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const isRunning = report?.status === 'running';

  return (
    <div className="space-y-4 text-xs">
      {/* Controles de análise */}
      <div className="card p-4 space-y-3">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div>
            <div className="font-semibold text-sm flex items-center gap-2">
              <HardDrive className="w-4 h-4 text-[var(--accent)]" />
              Análise de armazenamento (somente leitura)
            </div>
            <p className="text-[var(--text-secondary)]">
              Identifica diretórios pesados, arquivos grandes, duplicados validados por hash SHA-256 (ignorando hard
              links), compactados/instaladores e pastas vazias sem alterar nenhum arquivo pessoal.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            disabled={isRunning}
            onClick={() => void handlePickRoot()}
            className="cs-focus-ring inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] cursor-pointer disabled:opacity-40"
          >
            <FolderOpen className="w-3.5 h-3.5 text-[var(--accent)]" />
            Escolher pasta ou disco…
          </button>

          <span className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] mono-num text-[11px] max-w-md truncate">
            {rootPath || 'Nenhuma raiz selecionada'}
          </span>

          <select
            aria-label="Filtrar por idade"
            disabled={isRunning}
            value={olderThanDays}
            onChange={(e) => setOlderThanDays(Number(e.target.value))}
            className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)]"
          >
            <option value={0}>Qualquer data</option>
            <option value={30}>Mais antigos que 30 dias</option>
            <option value={90}>Mais antigos que 90 dias</option>
            <option value={365}>Mais antigos que 1 ano</option>
          </select>

          <label className="inline-flex items-center gap-1.5 cursor-pointer text-[var(--text-secondary)]">
            <input
              type="checkbox"
              disabled={isRunning}
              checked={includeDuplicates}
              onChange={(e) => setIncludeDuplicates(e.target.checked)}
            />
            Detectar duplicados (hash SHA-256)
          </label>

          {isRunning ? (
            <button
              type="button"
              onClick={() => void handleCancel()}
              className="cs-focus-ring inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--warn)] text-[var(--warn)] cursor-pointer"
            >
              <StopCircle className="w-3.5 h-3.5" />
              Cancelar análise
            </button>
          ) : (
            <button
              type="button"
              disabled={!rootPath}
              onClick={() => void handleStart()}
              className="cs-focus-ring inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg font-medium text-[#061210] cursor-pointer disabled:opacity-40"
              style={{ backgroundColor: 'var(--accent)' }}
            >
              Analisar agora
            </button>
          )}

          {report && !isRunning && (
            <button
              type="button"
              onClick={() => void handleExport()}
              className="cs-focus-ring inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Exportar sanitizado
            </button>
          )}
        </div>
      </div>

      {error && <div className="card p-3 text-[var(--danger)] border-[var(--danger)]">{error}</div>}
      {infoMsg && <div className="card p-3 text-[var(--ok)] selectable">{infoMsg}</div>}

      {/* Resumo e progresso indeterminado */}
      {report && (
        <div className="card p-4 space-y-3">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2 font-semibold">
              {isRunning && <Loader2 className="w-4 h-4 text-[var(--accent)] animate-spin" />}
              <span>
                {isRunning
                  ? report.phase === 'hashing-duplicates'
                    ? 'Calculando pré-hash e SHA-256 de possíveis duplicados…'
                    : 'Enumerando arquivos e diretórios…'
                  : `Análise ${report.status === 'completed' ? 'completa' : report.status === 'partial' ? 'parcial' : report.status === 'cancelled' ? 'cancelada' : 'com erro'}`}
              </span>
            </div>
            <div className="text-[11px] mono-num text-[var(--text-muted)]">
              {(report.durationMs / 1000).toFixed(2)}s • {report.scannedFiles} arquivos • {report.scannedDirs} pastas
            </div>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
            <div className="p-2.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
              <div className="text-[10.5px] text-[var(--text-muted)]">Espaço analisado</div>
              <div className="text-sm font-semibold mono-num">{formatBytes(report.totalBytes)}</div>
            </div>
            <div className="p-2.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
              <div className="text-[10.5px] text-[var(--text-muted)]">Duplicados (potencial)</div>
              <div className="text-sm font-semibold mono-num text-[var(--warn)]">
                {formatBytes(report.duplicateWastedBytes)} ({report.duplicateGroups.length} grupos)
              </div>
            </div>
            <div className="p-2.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
              <div className="text-[10.5px] text-[var(--text-muted)]">Pastas vazias</div>
              <div className="text-sm font-semibold mono-num">{report.emptyDirs.length}</div>
            </div>
            <div className="p-2.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
              <div className="text-[10.5px] text-[var(--text-muted)]">Inacessíveis / Reparse / Hard links</div>
              <div className="text-sm font-semibold mono-num">
                {report.inaccessibleCount} / {report.reparseSkippedCount} / {report.hardLinkIgnoredCount}
              </div>
            </div>
          </div>

          {/* Sub-abas de visualização */}
          {!isRunning && (
            <>
              <div className="flex items-center gap-1.5 flex-wrap pt-1 border-t border-[var(--border-subtle)]">
                {(
                  [
                    ['dirs', `Diretórios pesados (${report.heaviestDirs.length})`],
                    ['largest', `Arquivos grandes (${report.largestFiles.length})`],
                    ['duplicates', `Duplicados (${report.duplicateGroups.length})`],
                    ['archives', `Compactados/Instaladores (${report.archivesAndInstallers.length})`],
                    ['empty', `Pastas vazias (${report.emptyDirs.length})`],
                    ['distribution', 'Distribuição']
                  ] as Array<[SubView, string]>
                ).map(([k, label]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setSubView(k)}
                    className="cs-focus-ring px-2.5 py-1 rounded-lg border text-[11px] cursor-pointer"
                    style={{
                      borderColor: subView === k ? 'var(--accent)' : 'var(--border-subtle)',
                      backgroundColor: subView === k ? 'var(--accent-soft)' : 'var(--bg-elevated)'
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {subView === 'dirs' && (
                <div className="space-y-1.5">
                  {report.heaviestDirs.map((d) => (
                    <div
                      key={d.relativePath}
                      className="p-2.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0 flex-1 flex items-center gap-2">
                        <FolderTree className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
                        <span className="font-medium truncate">{d.relativePath}</span>
                        <span className="text-[10.5px] text-[var(--text-muted)] mono-num">({d.fileCount} arquivos)</span>
                      </div>
                      <span className="font-semibold mono-num shrink-0">{formatBytes(d.totalBytes)}</span>
                    </div>
                  ))}
                </div>
              )}

              {subView === 'largest' && (
                <div className="space-y-1.5 max-h-96 overflow-y-auto pr-1">
                  {report.largestFiles.slice(0, 50).map((f) => (
                    <div
                      key={f.path}
                      className="p-2.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="font-medium truncate">{f.name}</div>
                        <div className="text-[10.5px] mono-num text-[var(--text-muted)] truncate">{f.relativePath}</div>
                      </div>
                      <span className="font-semibold mono-num shrink-0">{formatBytes(f.sizeBytes)}</span>
                    </div>
                  ))}
                </div>
              )}

              {subView === 'duplicates' && (
                <div className="space-y-2 max-h-96 overflow-y-auto pr-1">
                  {report.duplicateGroups.length === 0 ? (
                    <div className="py-4 text-center text-[var(--text-muted)]">Nenhum grupo de duplicados encontrado.</div>
                  ) : (
                    report.duplicateGroups.map((g) => (
                      <div
                        key={g.hash}
                        className="p-3 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <span className="font-semibold inline-flex items-center gap-1.5">
                            <Copy className="w-3.5 h-3.5 text-[var(--warn)]" />
                            {g.files.length} cópias idênticas • {formatBytes(g.sizeBytes)} cada
                          </span>
                          <span className="text-[11px] mono-num text-[var(--warn)]">
                            Desperdício potencial: {formatBytes(g.wastedBytes)}
                          </span>
                        </div>
                        <div className="text-[10px] mono-num text-[var(--text-muted)]">SHA-256: {g.hash.slice(0, 24)}…</div>
                        <div className="space-y-0.5 text-[11px] mono-num text-[var(--text-secondary)]">
                          {g.files.map((f) => (
                            <div key={f.path} className="truncate">
                              • {f.relativePath}
                            </div>
                          ))}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}

              {subView === 'archives' && (
                <div className="space-y-1.5 max-h-96 overflow-y-auto pr-1">
                  {report.archivesAndInstallers.map((f) => (
                    <div
                      key={f.path}
                      className="p-2.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0 flex-1 flex items-center gap-2">
                        <FileArchive className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
                        <div className="min-w-0">
                          <div className="font-medium truncate">{f.name}</div>
                          <div className="text-[10.5px] mono-num text-[var(--text-muted)] truncate">{f.relativePath}</div>
                        </div>
                      </div>
                      <span className="font-semibold mono-num shrink-0">{formatBytes(f.sizeBytes)}</span>
                    </div>
                  ))}
                </div>
              )}

              {subView === 'empty' && (
                <div className="space-y-1 max-h-80 overflow-y-auto pr-1 text-[11px] mono-num text-[var(--text-secondary)]">
                  {report.emptyDirs.length === 0 ? (
                    <div className="py-4 text-center text-[var(--text-muted)]">Nenhuma pasta vazia encontrada.</div>
                  ) : (
                    report.emptyDirs.map((d) => <div key={d}>• {d}</div>)
                  )}
                </div>
              )}

              {subView === 'distribution' && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <div className="font-semibold text-[var(--text-secondary)]">Por categoria</div>
                    {report.byCategory.map((c) => (
                      <div
                        key={c.key}
                        className="p-2 rounded bg-[var(--bg-elevated)] flex items-center justify-between mono-num"
                      >
                        <span>{CAT_LABELS[c.key as StorageFileCategory] ?? c.key}</span>
                        <span>
                          {c.fileCount} • {formatBytes(c.totalBytes)}
                        </span>
                      </div>
                    ))}
                  </div>
                  <div className="space-y-1.5">
                    <div className="font-semibold text-[var(--text-secondary)]">Top extensões</div>
                    {report.byExtension.slice(0, 12).map((e) => (
                      <div
                        key={e.key}
                        className="p-2 rounded bg-[var(--bg-elevated)] flex items-center justify-between mono-num"
                      >
                        <span>{e.key}</span>
                        <span>
                          {e.fileCount} • {formatBytes(e.totalBytes)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
