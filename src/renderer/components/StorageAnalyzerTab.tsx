import { useEffect, useMemo, useState } from 'react';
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
import {
  Button,
  Checkbox,
  EmptyState,
  List,
  ListRow,
  Panel,
  Select,
  Tabs,
  Toast,
  type TabItem
} from '@renderer/components/ui';
import { formatBytes, formatDurationSec } from '@renderer/lib/format';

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

const AGE_OPTIONS = [
  { value: '0', label: 'Qualquer data' },
  { value: '30', label: 'Mais antigos que 30 dias' },
  { value: '90', label: 'Mais antigos que 90 dias' },
  { value: '365', label: 'Mais antigos que 1 ano' }
];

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
    } catch {
      setError('Não foi possível abrir o seletor de pasta. Tente novamente.');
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
    } catch {
      setError('Não foi possível iniciar a análise de armazenamento. Verifique a pasta selecionada.');
    }
  };

  const handleCancel = async () => {
    if (!report) return;
    try {
      const rep = await window.coreshift.deepClean.cancelStorageAnalysis(report.analysisId);
      if (rep) setReport(rep);
    } catch {
      setError('Não foi possível cancelar a análise em andamento.');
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
    } catch {
      setError('Não foi possível exportar a análise sanitizada. Tente novamente.');
    }
  };

  const isRunning = report?.status === 'running';

  const subViewTabs = useMemo<readonly TabItem<SubView>[]>(() => {
    if (!report) return [];
    return [
      { id: 'dirs', label: `Diretórios pesados (${report.heaviestDirs.length})` },
      { id: 'largest', label: `Arquivos grandes (${report.largestFiles.length})` },
      { id: 'duplicates', label: `Duplicados (${report.duplicateGroups.length})` },
      { id: 'archives', label: `Compactados e instaladores (${report.archivesAndInstallers.length})` },
      { id: 'empty', label: `Pastas vazias (${report.emptyDirs.length})` },
      { id: 'distribution', label: 'Distribuição' }
    ];
  }, [report]);

  return (
    <div className="space-y-4 text-[12.5px]">
      <Panel
        title="Análise de armazenamento (somente leitura)"
        description="Identifica diretórios pesados, arquivos grandes, duplicados validados por hash SHA-256 (ignorando hard links), compactados/instaladores e pastas vazias sem alterar nenhum arquivo pessoal."
        className="space-y-3"
      >
        <div className="flex items-end gap-2.5 flex-wrap">
          <Button
            size="sm"
            variant="secondary"
            disabled={isRunning}
            icon={<FolderOpen className="w-3.5 h-3.5" />}
            onClick={() => void handlePickRoot()}
          >
            Escolher pasta ou disco…
          </Button>

          <span className="px-2.5 py-1.5 rounded-[var(--radius-control)] bg-[var(--bg-elevated)] border border-[var(--border-subtle)] mono-num text-[11px] max-w-md truncate">
            {rootPath || 'Nenhuma raiz selecionada'}
          </span>

          <Select
            label="Idade dos arquivos"
            disabled={isRunning}
            value={String(olderThanDays)}
            onChange={(e) => setOlderThanDays(Number(e.target.value))}
            options={AGE_OPTIONS}
          />

          <div className="pb-1">
            <Checkbox
              label="Detectar duplicados (hash SHA-256)"
              disabled={isRunning}
              checked={includeDuplicates}
              onChange={(e) => setIncludeDuplicates(e.target.checked)}
            />
          </div>

          {isRunning ? (
            <Button
              size="sm"
              variant="secondary"
              icon={<StopCircle className="w-3.5 h-3.5 text-[var(--warn)]" />}
              onClick={() => void handleCancel()}
            >
              Cancelar análise
            </Button>
          ) : (
            <Button
              size="sm"
              variant="primary"
              disabled={!rootPath}
              disabledReason={!rootPath ? 'Escolha uma pasta ou disco antes de analisar' : undefined}
              icon={<HardDrive className="w-3.5 h-3.5" />}
              onClick={() => void handleStart()}
            >
              Analisar agora
            </Button>
          )}

          {report && !isRunning && (
            <Button
              size="sm"
              variant="secondary"
              icon={<Download className="w-3.5 h-3.5" />}
              onClick={() => void handleExport()}
            >
              Exportar sanitizado
            </Button>
          )}
        </div>
      </Panel>

      {error && <Toast tone="danger" message={error} onDismiss={() => setError(null)} />}
      {infoMsg && <Toast tone="safe" message={infoMsg} onDismiss={() => setInfoMsg(null)} />}

      {report && (
        <Panel className="space-y-3">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2 font-semibold text-[var(--text-primary)]">
              {isRunning && <Loader2 className="w-4 h-4 text-[var(--accent)] animate-spin" aria-hidden="true" />}
              <span>
                {isRunning
                  ? report.phase === 'hashing-duplicates'
                    ? 'Calculando pré-hash e SHA-256 de possíveis duplicados…'
                    : 'Enumerando arquivos e diretórios…'
                  : `Análise ${
                      report.status === 'completed'
                        ? 'completa'
                        : report.status === 'partial'
                          ? 'parcial'
                          : report.status === 'cancelled'
                            ? 'cancelada'
                            : 'com erro'
                    }`}
              </span>
            </div>
            <div className="text-[11px] tabular-nums text-[var(--text-muted)]">
              {formatDurationSec(report.durationMs, 2)} • {report.scannedFiles} arquivos • {report.scannedDirs} pastas
            </div>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
            <div className="p-2.5 rounded-[var(--radius-control)] bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
              <div className="text-[11px] text-[var(--text-muted)]">Espaço analisado</div>
              <div className="text-[14px] font-semibold tabular-nums text-[var(--text-primary)]">
                {formatBytes(report.totalBytes)}
              </div>
            </div>
            <div className="p-2.5 rounded-[var(--radius-control)] bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
              <div className="text-[11px] text-[var(--text-muted)]">Duplicados (potencial)</div>
              <div className="text-[14px] font-semibold mono-num text-[var(--warn)]">
                {formatBytes(report.duplicateWastedBytes)} ({report.duplicateGroups.length} grupos)
              </div>
            </div>
            <div className="p-2.5 rounded-[var(--radius-control)] bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
              <div className="text-[11px] text-[var(--text-muted)]">Pastas vazias</div>
              <div className="text-[14px] font-semibold mono-num text-[var(--text-primary)]">
                {report.emptyDirs.length}
              </div>
            </div>
            <div className="p-2.5 rounded-[var(--radius-control)] bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
              <div className="text-[11px] text-[var(--text-muted)]">Inacessíveis / Reparse / Hard links</div>
              <div className="text-[14px] font-semibold mono-num text-[var(--text-primary)]">
                {report.inaccessibleCount} / {report.reparseSkippedCount} / {report.hardLinkIgnoredCount}
              </div>
            </div>
          </div>

          {!isRunning && (
            <>
              <Tabs
                ariaLabel="Visualizações da análise de armazenamento"
                items={subViewTabs}
                activeId={subView}
                onChange={setSubView}
              />

              {subView === 'dirs' && (
                <List ariaLabel="Diretórios pesados">
                  {report.heaviestDirs.map((d) => (
                    <ListRow key={d.relativePath}>
                      <div className="min-w-0 flex-1 flex items-center gap-2">
                        <FolderTree className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" aria-hidden="true" />
                        <span className="font-medium truncate">{d.relativePath}</span>
                        <span className="text-[11px] text-[var(--text-muted)] mono-num">({d.fileCount} arquivos)</span>
                      </div>
                      <span className="font-semibold mono-num shrink-0">{formatBytes(d.totalBytes)}</span>
                    </ListRow>
                  ))}
                </List>
              )}

              {subView === 'largest' && (
                <div className="max-h-96 overflow-y-auto">
                  <List ariaLabel="Arquivos grandes">
                    {report.largestFiles.slice(0, 50).map((f) => (
                      <ListRow key={f.path}>
                        <div className="min-w-0 flex-1">
                          <div className="font-medium truncate">{f.name}</div>
                          <div className="text-[11px] mono-num text-[var(--text-muted)] truncate">{f.relativePath}</div>
                        </div>
                        <span className="font-semibold mono-num shrink-0">{formatBytes(f.sizeBytes)}</span>
                      </ListRow>
                    ))}
                  </List>
                </div>
              )}

              {subView === 'duplicates' && (
                <div className="max-h-96 overflow-y-auto">
                  {report.duplicateGroups.length === 0 ? (
                    <EmptyState
                      title="Nenhum grupo de duplicados encontrado"
                      description="Nenhum arquivo idêntico foi detectado na raiz analisada."
                    />
                  ) : (
                    <List ariaLabel="Grupos de arquivos duplicados">
                      {report.duplicateGroups.map((g) => (
                        <ListRow key={g.hash} className="flex-col items-stretch gap-1.5">
                          <div className="flex items-center justify-between gap-2 flex-wrap">
                            <span className="font-semibold inline-flex items-center gap-1.5">
                              <Copy className="w-3.5 h-3.5 text-[var(--warn)]" aria-hidden="true" />
                              {g.files.length} cópias idênticas • {formatBytes(g.sizeBytes)} cada
                            </span>
                            <span className="text-[11px] mono-num text-[var(--warn)]">
                              Desperdício potencial: {formatBytes(g.wastedBytes)}
                            </span>
                          </div>
                          <div className="text-[11px] mono-num text-[var(--text-muted)]">
                            SHA-256: {g.hash.slice(0, 24)}…
                          </div>
                          <div className="space-y-0.5 text-[11px] mono-num text-[var(--text-secondary)]">
                            {g.files.map((f) => (
                              <div key={f.path} className="truncate">
                                • {f.relativePath}
                              </div>
                            ))}
                          </div>
                        </ListRow>
                      ))}
                    </List>
                  )}
                </div>
              )}

              {subView === 'archives' && (
                <div className="max-h-96 overflow-y-auto">
                  <List ariaLabel="Compactados e instaladores">
                    {report.archivesAndInstallers.map((f) => (
                      <ListRow key={f.path}>
                        <div className="min-w-0 flex-1 flex items-center gap-2">
                          <FileArchive className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" aria-hidden="true" />
                          <div className="min-w-0">
                            <div className="font-medium truncate">{f.name}</div>
                            <div className="text-[11px] mono-num text-[var(--text-muted)] truncate">
                              {f.relativePath}
                            </div>
                          </div>
                        </div>
                        <span className="font-semibold mono-num shrink-0">{formatBytes(f.sizeBytes)}</span>
                      </ListRow>
                    ))}
                  </List>
                </div>
              )}

              {subView === 'empty' && (
                <div className="max-h-80 overflow-y-auto text-[11px] mono-num text-[var(--text-secondary)]">
                  {report.emptyDirs.length === 0 ? (
                    <EmptyState
                      title="Nenhuma pasta vazia encontrada"
                      description="Todos os diretórios analisados possuem conteúdo."
                    />
                  ) : (
                    <List ariaLabel="Pastas vazias">
                      {report.emptyDirs.map((d) => (
                        <ListRow key={d} className="py-1.5">
                          <span className="truncate">{d}</span>
                        </ListRow>
                      ))}
                    </List>
                  )}
                </div>
              )}

              {subView === 'distribution' && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <div className="font-semibold text-[var(--text-secondary)]">Por categoria</div>
                    <List ariaLabel="Distribuição por categoria">
                      {report.byCategory.map((c) => (
                        <ListRow key={c.key} className="py-2 mono-num">
                          <span>{CAT_LABELS[c.key as StorageFileCategory] ?? c.key}</span>
                          <span>
                            {c.fileCount} • {formatBytes(c.totalBytes)}
                          </span>
                        </ListRow>
                      ))}
                    </List>
                  </div>
                  <div className="space-y-1.5">
                    <div className="font-semibold text-[var(--text-secondary)]">Top extensões</div>
                    <List ariaLabel="Principais extensões">
                      {report.byExtension.slice(0, 12).map((e) => (
                        <ListRow key={e.key} className="py-2 mono-num">
                          <span>{e.key}</span>
                          <span>
                            {e.fileCount} • {formatBytes(e.totalBytes)}
                          </span>
                        </ListRow>
                      ))}
                    </List>
                  </div>
                </div>
              )}
            </>
          )}
        </Panel>
      )}
    </div>
  );
}
