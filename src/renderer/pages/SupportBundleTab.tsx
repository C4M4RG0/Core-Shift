import { useEffect, useState } from 'react';
import { Check, Copy, Download, EyeOff, FileText, RefreshCw } from 'lucide-react';
import type {
  SupportBundleFile,
  SupportBundleOptions,
  SupportBundlePreview
} from '@shared/types/support-bundle';
import { formatBytes } from '@renderer/lib/format';
import { Button, Checkbox, Panel, Switch, Tabs, Toast } from '@renderer/components/ui';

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
    } catch {
      setError('Não foi possível gerar a prévia do pacote de suporte.');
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
    } catch {
      setError('Não foi possível salvar o pacote de suporte localmente.');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-4">
      <Panel>
        <div className="flex items-center justify-between gap-4 flex-wrap text-xs">
          <div className="flex items-start gap-2.5 flex-1 min-w-0">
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

          <Switch
            label="Ocultar dados sensíveis"
            checked={options.redactSensitiveData}
            onChange={(checked) => setOptions((o) => ({ ...o, redactSensitiveData: checked }))}
          />
        </div>
      </Panel>

      {/* Configuração das categorias e intervalo */}
      <Panel
        title="Conteúdo do pacote"
        actions={
          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              loading={loading}
              icon={<RefreshCw className="w-3.5 h-3.5" />}
              onClick={() => void loadPreview(options)}
            >
              Atualizar prévia
            </Button>
            <Button
              variant="primary"
              size="sm"
              loading={exporting}
              disabled={loading}
              icon={<Download className="w-3.5 h-3.5" />}
              onClick={() => void handleExport()}
            >
              {exporting ? 'Salvando…' : 'Gerar pacote local…'}
            </Button>
          </div>
        }
      >
        <div className="space-y-3 text-xs">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-semibold text-[var(--text-primary)]">Intervalo incluído:</span>
            <Tabs
              variant="inline"
              ariaLabel="Intervalo do pacote de suporte"
              activeId={String(options.days)}
              onChange={(id) => setOptions((o) => ({ ...o, days: Number(id) }))}
              items={[1, 7, 14, 30].map((d) => ({ id: String(d), label: `${d}d` }))}
            />
          </div>

          <div className="flex flex-wrap items-center gap-4 pt-3 border-t border-[var(--border-subtle)]">
            <Checkbox
              label="Versão do CoreShift"
              checked={options.includeAppInfo}
              onChange={(e) => setOptions((o) => ({ ...o, includeAppInfo: e.target.checked }))}
            />
            <Checkbox
              label="Informações do sistema"
              checked={options.includeSystemInfo}
              onChange={(e) => setOptions((o) => ({ ...o, includeSystemInfo: e.target.checked }))}
            />
            <Checkbox
              label="Erros e avisos recentes"
              checked={options.includeRecentErrors}
              onChange={(e) => setOptions((o) => ({ ...o, includeRecentErrors: e.target.checked }))}
            />
            <Checkbox
              label="Eventos de confiabilidade"
              checked={options.includeReliabilityEvents}
              onChange={(e) => setOptions((o) => ({ ...o, includeReliabilityEvents: e.target.checked }))}
            />
            <Checkbox
              label="Comparação de inventário"
              checked={options.includeInventoryDiff}
              onChange={(e) => setOptions((o) => ({ ...o, includeInventoryDiff: e.target.checked }))}
            />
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
      </Panel>

      {error && <Toast tone="danger" message={error} onDismiss={() => setError(null)} />}
      {savedPath && <Toast tone="safe" message={savedPath} onDismiss={() => setSavedPath(null)} />}

      {/* Visualizador da prévia dos arquivos */}
      <Panel
        title="Prévia dos arquivos"
        actions={
          <Button
            variant="secondary"
            size="sm"
            disabled={!currentFile}
            icon={copied ? <Check className="w-3.5 h-3.5 text-[var(--ok)]" /> : <Copy className="w-3.5 h-3.5" />}
            onClick={() => void handleCopy()}
          >
            {copied ? 'Copiado' : 'Copiar este arquivo'}
          </Button>
        }
      >
        <div className="space-y-3">
          {(preview?.files ?? []).length > 0 && (
            <Tabs
              variant="inline"
              ariaLabel="Arquivos do pacote de suporte"
              activeId={currentFile?.name ?? activeFile}
              onChange={(id) => setActiveFile(id as SupportBundleFile['name'])}
              items={(preview?.files ?? []).map((f) => ({
                id: f.name,
                label: `${f.name} (${formatBytes(f.bytes, 1)})`,
                icon: <FileText className="w-3.5 h-3.5" />
              }))}
            />
          )}

          <pre className="p-3 rounded-lg bg-[var(--bg-base)] border border-[var(--border-subtle)] text-[11px] font-mono overflow-auto max-h-96 whitespace-pre-wrap selectable">
            {loading ? 'Gerando prévia do pacote de suporte…' : currentFile?.content ?? 'Sem prévia.'}
          </pre>
        </div>
      </Panel>
    </div>
  );
}
