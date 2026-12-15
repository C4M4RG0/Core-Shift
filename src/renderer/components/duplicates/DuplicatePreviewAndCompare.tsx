import { ExternalLink, FolderOpen, X } from 'lucide-react';
import type { DuplicateFileEntry } from '@shared/types/duplicates';
import { EXECUTABLE_OPEN_BLOCKED_NOTE, isSafeToOpenInDefaultApp } from '@shared/lib/safe-open-file';
import { Button, Panel } from '@renderer/components/ui';
import { formatBytes, formatDateTime } from '@renderer/lib/format';
import { DuplicateThumbnail } from './DuplicateThumbnail';

function formatDims(f: DuplicateFileEntry): string {
  return f.imageWidth && f.imageHeight ? `${f.imageWidth} × ${f.imageHeight} px` : 'Não aplicável';
}

function formatCamera(f: DuplicateFileEntry): string {
  const parts = [f.cameraMake, f.cameraModel].filter(Boolean);
  return parts.length > 0 ? parts.join(' ') : 'Indisponível';
}

function formatCaptureDate(f: DuplicateFileEntry): string {
  if (f.capturedAtMs !== null) return formatDateTime(f.capturedAtMs);
  return 'Data de captura indisponível';
}

export function DuplicateFilePreviewPanel({
  sessionId,
  file,
  onClose,
  onOpenFile,
  onShowInFolder
}: {
  sessionId: string;
  file: DuplicateFileEntry;
  onClose: () => void;
  onOpenFile: (path: string) => void;
  onShowInFolder: (path: string) => void;
}) {
  return (
    <Panel
      title="Pré-visualização do arquivo"
      actions={
        <Button size="sm" variant="ghost" aria-label="Fechar pré-visualização" onClick={onClose}>
          <X className="w-4 h-4" />
        </Button>
      }
      className="space-y-3"
    >
      <div className="flex items-start gap-4 flex-wrap sm:flex-nowrap">
        <DuplicateThumbnail
          sessionId={sessionId}
          filePath={file.path}
          extension={file.extension}
          size={256}
          className="w-36 h-36"
        />
        <div className="min-w-0 flex-1 space-y-1.5 text-[12px]">
          <div className="font-semibold text-[14px] text-[var(--text-primary)] break-all">{file.name}</div>
          <div className="text-[11.5px] mono-num text-[var(--text-muted)] break-all">{file.dir}</div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1 pt-1">
            <div>
              <span className="text-[var(--text-muted)]">Tamanho:</span>{' '}
              <span className="mono-num text-[var(--text-primary)]">{formatBytes(file.sizeBytes)}</span>
            </div>
            <div>
              <span className="text-[var(--text-muted)]">Dimensões:</span>{' '}
              <span className="mono-num text-[var(--text-primary)]">{formatDims(file)}</span>
            </div>
            <div>
              <span className="text-[var(--text-muted)]">Modificação:</span>{' '}
              <span className="tabular-nums text-[var(--text-primary)]">{formatDateTime(file.mtimeMs)}</span>
            </div>
            <div>
              <span className="text-[var(--text-muted)]">Captura (EXIF):</span>{' '}
              <span className="tabular-nums text-[var(--text-primary)]">{formatCaptureDate(file)}</span>
            </div>
            <div>
              <span className="text-[var(--text-muted)]">Câmera:</span>{' '}
              <span className="text-[var(--text-primary)]">{formatCamera(file)}</span>
            </div>
            {file.sha256 && (
              <div className="truncate" title={file.sha256}>
                <span className="text-[var(--text-muted)]">SHA-256:</span>{' '}
                <span className="mono-num text-[var(--text-secondary)]">{file.sha256.slice(0, 20)}…</span>
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 pt-2 flex-wrap">
            {isSafeToOpenInDefaultApp(file.path) && (
              <Button
                size="sm"
                variant="secondary"
                icon={<ExternalLink className="w-3.5 h-3.5" />}
                onClick={() => onOpenFile(file.path)}
              >
                Abrir no aplicativo padrão
              </Button>
            )}
            <Button
              size="sm"
              variant="secondary"
              icon={<FolderOpen className="w-3.5 h-3.5" />}
              onClick={() => onShowInFolder(file.path)}
            >
              Mostrar na pasta
            </Button>
            {!isSafeToOpenInDefaultApp(file.path) && (
              <span className="text-[11.5px] text-[var(--text-muted)]">
                {EXECUTABLE_OPEN_BLOCKED_NOTE}
              </span>
            )}
          </div>
        </div>
      </div>
    </Panel>
  );
}

export function DuplicateSideBySideComparePanel({
  sessionId,
  files,
  onClose,
  onOpenFile,
  onShowInFolder
}: {
  sessionId: string;
  files: DuplicateFileEntry[];
  onClose: () => void;
  onOpenFile: (path: string) => void;
  onShowInFolder: (path: string) => void;
}) {
  const shown = files.slice(0, 4);
  if (shown.length < 2) return null;

  const isDiff = (getter: (f: DuplicateFileEntry) => string): boolean => {
    const vals = new Set(shown.map(getter));
    return vals.size > 1;
  };

  const rows: Array<{ label: string; diff: boolean; value: (f: DuplicateFileEntry) => string; mono?: boolean }> = [
    { label: 'Tamanho', diff: isDiff((f) => String(f.sizeBytes)), value: (f) => formatBytes(f.sizeBytes), mono: true },
    { label: 'Data usada', diff: isDiff((f) => String(f.comparedDateMs)), value: (f) => formatDateTime(f.comparedDateMs) },
    { label: 'Data de captura', diff: isDiff(formatCaptureDate), value: formatCaptureDate },
    { label: 'Dimensões', diff: isDiff(formatDims), value: formatDims, mono: true },
    { label: 'Câmera', diff: isDiff(formatCamera), value: formatCamera },
    { label: 'SHA-256', diff: isDiff((f) => f.sha256 ?? ''), value: (f) => (f.sha256 ? `${f.sha256.slice(0, 16)}…` : '—'), mono: true }
  ];

  return (
    <Panel
      title={`Comparar lado a lado (${shown.length} arquivos)`}
      description="Campos destacados em âmbar indicam diferenças entre os arquivos comparados."
      actions={
        <Button size="sm" variant="secondary" icon={<X className="w-3.5 h-3.5" />} onClick={onClose}>
          Fechar comparação
        </Button>
      }
      className="space-y-3"
    >
      <div
        className="grid gap-3"
        style={{ gridTemplateColumns: `repeat(${shown.length}, minmax(0, 1fr))` }}
      >
        {shown.map((f) => (
          <div
            key={f.id}
            className="rounded-[var(--radius-control)] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3 space-y-2.5 min-w-0"
          >
            <div className="flex flex-col items-center gap-2">
              <DuplicateThumbnail
                sessionId={sessionId}
                filePath={f.path}
                extension={f.extension}
                size={256}
                className="w-full h-40"
              />
              <div className="w-full min-w-0">
                <div className="font-semibold text-[12.5px] text-[var(--text-primary)] truncate" title={f.name}>
                  {f.name}
                </div>
                <div className="text-[11px] mono-num text-[var(--text-muted)] truncate" title={f.dir}>
                  {f.dir}
                </div>
              </div>
            </div>

            <div className="space-y-1 text-[11.5px] pt-1 border-t border-[var(--border-subtle)]">
              {rows.map((r) => (
                <div
                  key={r.label}
                  className={`px-2 py-1 rounded-[var(--radius-control)] ${
                    r.diff ? 'bg-[var(--risk-moderate-bg)] text-[var(--warn)] font-medium' : 'text-[var(--text-secondary)]'
                  }`}
                >
                  <div className="text-[11px] text-[var(--text-muted)]">{r.label}</div>
                  <div className={`truncate ${r.mono ? 'mono-num' : 'tabular-nums'}`} title={r.value(f)}>
                    {r.value(f)}
                  </div>
                </div>
              ))}
            </div>

            <div className="space-y-1 pt-1">
              <div className="flex items-center gap-1.5 flex-wrap">
                {isSafeToOpenInDefaultApp(f.path) && (
                  <Button size="sm" variant="ghost" onClick={() => onOpenFile(f.path)}>
                    Abrir
                  </Button>
                )}
                <Button size="sm" variant="ghost" onClick={() => onShowInFolder(f.path)}>
                  Mostrar na pasta
                </Button>
              </div>
              {!isSafeToOpenInDefaultApp(f.path) && (
                <div className="text-[11px] text-[var(--text-muted)]">
                  {EXECUTABLE_OPEN_BLOCKED_NOTE}
                </div>
              )}
            </div>
          </div>
        ))}
      </div>
    </Panel>
  );
}
