import { useEffect, useState } from 'react';
import { Check, Copy, Download, EyeOff, FileText, RefreshCw } from 'lucide-react';
import type {
  SupportBundleFile,
  SupportBundleOptions,
  SupportBundlePreview
} from '@shared/types/support-bundle';
import { formatBytes } from '@renderer/lib/format';

export function SupportBundleTab() {
  const [options, setOptions] = useState<SupportBundleOptions>({
    days: 7,
    includeAppInfo: true,
    includeSystemInfo: true,
    includeRecentErrors: true,
    includeReliabilityEvents: true,
    includeInventoryDiff: true,
    redactSensitiveData: true
  });

  const [preview, setPreview] = useState<SupportBundlePreview | null>(null);
  const [activeFile, setActiveFile] = useState<SupportBundleFile['name']>('report.md');
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [copied, setCopied] = useState(false);
  const [savedPath, setSavedPath] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadPreview = async (opts: SupportBundleOptions) => {
    setLoading(true);
    setError(null);
    setSavedPath(null);
    try {
      const data = await window.coreshift.supportBundle.preview(opts);
      setPreview(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadPreview(options);
  }, [options]);

  const currentFile = preview?.files.find((f) => f.name === activeFile) ?? preview?.files[0] ?? null;

  const handleCopy = async () => {
    if (!currentFile) return;
    await navigator.clipboard.writeText(currentFile.content);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleExport = async () => {
    setExporting(true);
    setError(null);
    setSavedPath(null);
    try {
      const res = await window.coreshift.supportBundle.exportLocal(options);
      if (res.saved && res.directory) {
        setSavedPath(`Pacote salvo localmente em: ${res.directory} (${res.filesWritten.join(', ')})`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-4">
      <div
        className="card p-4 flex items-center justify-between gap-4 flex-wrap text-xs"
        style={{ borderColor: 'var(--accent-border)', backgroundColor: 'var(--accent-soft)' }}
      >
        <div className="flex items-start gap-2.5">
          <EyeOff className="w-4 h-4 mt-0.5 shrink-0 text-[var(--accent)]" />
          <div>
            <div className="font-semibold text-[var(--text-primary)]">
              Ocultação automática de dados sensíveis (ativa por padrão)
            </div>
            <p className="text-[var(--text-secondary)] mt-0.5">
              Aplica as mesmas regras a <code>report.md</code>, <code>bundle.json</code> e <code>logs.txt</code>:
              oculta nomes de usuário, identificadores do dispositivo, IPs/MACs, caminhos pessoais, argumentos de
              processos e possíveis segredos/tokens. O pacote é salvo apenas localmente; o envio cabe a você.
            </p>
          </div>
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={options.redactSensitiveData}
          onClick={() => setOptions((o) => ({ ...o, redactSensitiveData: !o.redactSensitiveData }))}
          className="w-11 h-6 rounded-full p-0.5 transition-colors cursor-pointer shrink-0"
          style={{ backgroundColor: options.redactSensitiveData ? 'var(--accent)' : 'var(--bg-elevated)' }}
        >
          <span
            className="block w-5 h-5 rounded-full bg-white transition-transform"
            style={{ transform: options.redactSensitiveData ? 'translateX(20px)' : 'translateX(0)' }}
          />
        </button>
      </div>

      {/* Configuração das categorias e intervalo */}
      <div className="card p-4 space-y-3 text-xs">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div className="flex items-center gap-2">
            <span className="font-semibold">Intervalo incluído:</span>
            <div className="flex items-center rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] p-0.5">
              {[1, 7, 14, 30].map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setOptions((o) => ({ ...o, days: d }))}
                  className="px-2.5 py-1 rounded-md mono-num cursor-pointer"
                  style={{
                    backgroundColor: options.days === d ? 'var(--accent-soft)' : 'transparent',
                    color: options.days === d ? 'var(--accent)' : 'var(--text-secondary)'
                  }}
                >
                  {d}d
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void loadPreview(options)}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Atualizar prévia
            </button>
            <button
              type="button"
              onClick={() => void handleExport()}
              disabled={exporting || loading}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg font-medium text-[#061210] cursor-pointer disabled:opacity-50"
              style={{ backgroundColor: 'var(--accent)' }}
            >
              <Download className="w-3.5 h-3.5" />
              {exporting ? 'Salvando…' : 'Gerar pacote local…'}
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-4 pt-2 border-t border-[var(--border-subtle)]">
          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={options.includeAppInfo}
              onChange={(e) => setOptions((o) => ({ ...o, includeAppInfo: e.target.checked }))}
            />
            Versão do CoreShift
          </label>
          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={options.includeSystemInfo}
              onChange={(e) => setOptions((o) => ({ ...o, includeSystemInfo: e.target.checked }))}
            />
            Informações do sistema
          </label>
          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={options.includeRecentErrors}
              onChange={(e) => setOptions((o) => ({ ...o, includeRecentErrors: e.target.checked }))}
            />
            Erros e avisos recentes
          </label>
          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={options.includeReliabilityEvents}
              onChange={(e) => setOptions((o) => ({ ...o, includeReliabilityEvents: e.target.checked }))}
            />
            Eventos de confiabilidade
          </label>
          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={options.includeInventoryDiff}
              onChange={(e) => setOptions((o) => ({ ...o, includeInventoryDiff: e.target.checked }))}
            />
            Comparação de inventário
          </label>
        </div>

        {preview && (
          <div className="text-[11px] text-[var(--text-secondary)]">
            {preview.redactionStats.enabled
              ? `Ocultação aplicada: ${preview.redactionStats.totalRedactions} item(ns) sanitizado(s)${
                  preview.redactionStats.categoriesApplied.length > 0
                    ? ` (${preview.redactionStats.categoriesApplied.join(', ')})`
                    : ''
                }.`
              : 'Atenção: ocultação desativada — revise o conteúdo antes de compartilhar.'}
          </div>
        )}
      </div>

      {error && <div className="card p-3 text-xs text-[var(--danger)] border-[var(--danger)]">{error}</div>}
      {savedPath && <div className="card p-3 text-xs text-[var(--ok)] border-[var(--ok)]/40 selectable">{savedPath}</div>}

      {/* Visualizador da prévia dos arquivos */}
      <div className="card p-4 space-y-3">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-1.5">
            {(preview?.files ?? []).map((f) => (
              <button
                key={f.name}
                type="button"
                onClick={() => setActiveFile(f.name)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs mono-num cursor-pointer"
                style={{
                  backgroundColor: activeFile === f.name ? 'var(--accent-soft)' : 'var(--bg-elevated)',
                  color: activeFile === f.name ? 'var(--accent)' : 'var(--text-secondary)',
                  border: activeFile === f.name ? '1px solid var(--accent-border)' : '1px solid var(--border-subtle)'
                }}
              >
                <FileText className="w-3.5 h-3.5" />
                {f.name} ({formatBytes(f.bytes, 1)})
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => void handleCopy()}
            disabled={!currentFile}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs border border-[var(--border-subtle)] bg-[var(--bg-elevated)] cursor-pointer disabled:opacity-40"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-[var(--ok)]" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? 'Copiado' : 'Copiar este arquivo'}
          </button>
        </div>

        <pre className="p-3 rounded-lg bg-[var(--bg-base)] border border-[var(--border-subtle)] text-[11px] font-mono overflow-auto max-h-96 whitespace-pre-wrap selectable">
          {loading ? 'Gerando prévia do pacote de suporte…' : currentFile?.content ?? 'Sem prévia.'}
        </pre>
      </div>
    </div>
  );
}
