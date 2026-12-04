import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  HardDrive,
  Info,
  RefreshCw,
  ShieldCheck,
  Terminal,
  Wrench
} from 'lucide-react';
import type {
  AllowedToolUri,
  IntegrityCheckKind,
  IntegrityCheckResult,
  TrimStatusReport
} from '@shared/types/v050';
import { useAppStore } from '@renderer/stores/useAppStore';
import { UNAVAILABLE } from '@renderer/lib/format';
import { SystemMaintenanceTab } from '@renderer/components/SystemMaintenanceTab';

const SHORTCUTS: Array<{ label: string; description: string; uri: AllowedToolUri }> = [
  { label: 'Windows Update', description: 'Atualizações do sistema e drivers', uri: 'ms-settings:windowsupdate' },
  { label: 'Segurança do Windows', description: 'Defender, proteção contra vírus e firewall', uri: 'windowsdefender:' },
  { label: 'Status da Rede', description: 'Adaptadores, proxy e solução de problemas', uri: 'ms-settings:network-status' },
  { label: 'Armazenamento', description: 'Sensor de Armazenamento e uso por categoria', uri: 'ms-settings:storagesense' },
  { label: 'Tela e Gráficos', description: 'Resolução, taxa de atualização e GPU', uri: 'ms-settings:display' },
  { label: 'Energia e Suspensão', description: 'Tempos de tela e suspensão do Windows', uri: 'ms-settings:powersleep' },
  { label: 'Aplicativos Instalados', description: 'Desinstalação oficial do Windows', uri: 'ms-settings:appsfeatures' },
  { label: 'Apps de Inicialização', description: 'Controle nativo de inicialização', uri: 'ms-settings:startupapps' }
];

export function ToolsPage() {
  const systemInfo = useAppStore((s) => s.systemInfo);
  const [tab, setTab] = useState<'utilities' | 'maintenance'>('utilities');

  const [trim, setTrim] = useState<TrimStatusReport | null>(null);
  const [loadingTrim, setLoadingTrim] = useState(false);

  const [runningCheck, setRunningCheck] = useState<IntegrityCheckKind | null>(null);
  const [checkResult, setCheckResult] = useState<IntegrityCheckResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadTrim = async () => {
    setLoadingTrim(true);
    setError(null);
    try {
      const res = await window.coreshift.tools.checkTrim();
      setTrim(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoadingTrim(false);
    }
  };

  useEffect(() => {
    void loadTrim();
  }, []);

  const handleOpenUri = async (uri: AllowedToolUri) => {
    setError(null);
    try {
      await window.coreshift.tools.openUri(uri);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleRunCheck = async (kind: IntegrityCheckKind) => {
    setRunningCheck(kind);
    setError(null);
    setCheckResult(null);
    try {
      const res = await window.coreshift.tools.runIntegrityCheck(kind);
      setCheckResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setRunningCheck(null);
    }
  };

  return (
    <div className="space-y-5 max-w-[1440px] mx-auto">
      <div>
        <h2 className="text-base font-semibold flex items-center gap-2">
          <Wrench className="w-4 h-4 text-[var(--accent)]" />
          Ferramentas do Sistema &amp; Integridade
        </h2>
        <p className="text-xs text-[var(--text-secondary)]">
          Atalhos administrativos oficiais do Windows, manutenção guiada, verificação de TRIM/discos, diagnóstico SFC/DISM e guia seguro de BIOS.
        </p>
      </div>

      <div
        role="tablist"
        aria-label="Seções de Ferramentas"
        className="inline-flex items-center gap-1 p-1 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs"
      >
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'utilities'}
          onClick={() => setTab('utilities')}
          className="cs-focus-ring px-3.5 py-1.5 rounded-lg font-medium transition-colors cursor-pointer"
          style={{
            backgroundColor: tab === 'utilities' ? 'var(--accent-soft)' : 'transparent',
            color: tab === 'utilities' ? 'var(--accent-text)' : 'var(--text-secondary)',
            border: tab === 'utilities' ? '1px solid var(--accent-border)' : '1px solid transparent'
          }}
        >
          Utilitários e integridade
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'maintenance'}
          onClick={() => setTab('maintenance')}
          className="cs-focus-ring px-3.5 py-1.5 rounded-lg font-medium transition-colors cursor-pointer"
          style={{
            backgroundColor: tab === 'maintenance' ? 'var(--accent-soft)' : 'transparent',
            color: tab === 'maintenance' ? 'var(--accent-text)' : 'var(--text-secondary)',
            border: tab === 'maintenance' ? '1px solid var(--accent-border)' : '1px solid transparent'
          }}
        >
          Manutenção do sistema
        </button>
      </div>

      {tab === 'maintenance' ? (
        <SystemMaintenanceTab />
      ) : (
        <>

      {error && <div className="card p-3 text-xs text-[var(--danger)] border-[var(--danger)]">{error}</div>}

      {/* Atalhos administrativos */}
      <div className="card p-4 space-y-3">
        <h3 className="text-sm font-semibold">Atalhos Oficiais do Windows</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {SHORTCUTS.map((s) => (
            <button
              key={s.uri}
              type="button"
              onClick={() => void handleOpenUri(s.uri)}
              className="p-3 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] hover:border-[var(--accent)] text-left cursor-pointer transition-colors"
            >
              <div className="flex items-center justify-between gap-2 text-xs font-semibold">
                <span>{s.label}</span>
                <ExternalLink className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
              </div>
              <div className="text-[11px] text-[var(--text-secondary)] mt-1">{s.description}</div>
            </button>
          ))}
        </div>
      </div>

      {/* Integridade do sistema (SFC / DISM somente leitura) */}
      <div className="card p-4 space-y-3">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div>
            <h3 className="text-sm font-semibold flex items-center gap-2">
              <Terminal className="w-4 h-4 text-[var(--accent)]" />
              Verificação de Integridade do Windows (Somente Leitura)
            </h3>
            <p className="text-xs text-[var(--text-secondary)]">
              Executa apenas verificações não destrutivas (`sfc /verifyonly`, `DISM /CheckHealth` e `/ScanHealth`). Exige privilégios de Administrador.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap text-xs">
          <button
            type="button"
            disabled={runningCheck !== null}
            onClick={() => void handleRunCheck('dism-check')}
            className="px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:border-[var(--accent)] cursor-pointer disabled:opacity-50"
          >
            {runningCheck === 'dism-check' ? 'Executando DISM /CheckHealth...' : 'DISM /CheckHealth (Rápido)'}
          </button>
          <button
            type="button"
            disabled={runningCheck !== null}
            onClick={() => void handleRunCheck('dism-scan')}
            className="px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:border-[var(--accent)] cursor-pointer disabled:opacity-50"
          >
            {runningCheck === 'dism-scan' ? 'Executando DISM /ScanHealth...' : 'DISM /ScanHealth (Profundo)'}
          </button>
          <button
            type="button"
            disabled={runningCheck !== null}
            onClick={() => void handleRunCheck('sfc-verify')}
            className="px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:border-[var(--accent)] cursor-pointer disabled:opacity-50"
          >
            {runningCheck === 'sfc-verify' ? 'Executando SFC /verifyonly...' : 'SFC /verifyonly'}
          </button>
        </div>

        {checkResult && (
          <div className="space-y-2">
            <div
              className="p-3 rounded-lg border text-xs flex items-start gap-2"
              style={{
                borderColor: checkResult.ok
                  ? 'var(--success)'
                  : checkResult.requiresAdmin
                    ? 'var(--warning)'
                    : 'var(--danger)',
                backgroundColor: 'var(--bg-elevated)'
              }}
            >
              {checkResult.ok ? (
                <CheckCircle2 className="w-4 h-4 text-[var(--success)] shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-[var(--warning)] shrink-0 mt-0.5" />
              )}
              <div>
                <div className="font-semibold">{checkResult.summary}</div>
                <div className="text-[11px] text-[var(--text-muted)] mono-num mt-0.5">
                  Código: {checkResult.exitCode} • Duração: {(checkResult.durationMs / 1000).toFixed(1)}s
                </div>
              </div>
            </div>
            {checkResult.output && (
              <pre className="p-3 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[11px] text-[var(--text-secondary)] overflow-x-auto max-h-56 mono-num whitespace-pre-wrap">
                {checkResult.output}
              </pre>
            )}
          </div>
        )}
      </div>

      {/* TRIM & Saúde de Discos + Guia BIOS/XMP/EXPO/ReBAR */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="card p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold flex items-center gap-2">
              <HardDrive className="w-4 h-4 text-[var(--accent)]" />
              TRIM e Saúde dos Discos
            </h3>
            <button
              type="button"
              onClick={() => void loadTrim()}
              disabled={loadingTrim}
              className="inline-flex items-center gap-1 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingTrim ? 'animate-spin' : ''}`} />
              Reverificar
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2.5 text-xs">
            <div className="p-2.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
              <div className="text-[11px] text-[var(--text-muted)]">TRIM (NTFS)</div>
              <div className="font-semibold mt-0.5">
                {trim?.ntfsTrimEnabled === null || trim?.ntfsTrimEnabled === undefined
                  ? UNAVAILABLE
                  : trim.ntfsTrimEnabled
                    ? 'Habilitado (recomendado)'
                    : 'Desabilitado'}
              </div>
            </div>
            <div className="p-2.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
              <div className="text-[11px] text-[var(--text-muted)]">TRIM (ReFS)</div>
              <div className="font-semibold mt-0.5">
                {trim?.refsTrimEnabled === null || trim?.refsTrimEnabled === undefined
                  ? UNAVAILABLE
                  : trim.refsTrimEnabled
                    ? 'Habilitado'
                    : 'Desabilitado'}
              </div>
            </div>
          </div>

          <div className="space-y-1.5 text-xs">
            {(systemInfo?.disks ?? []).map((d) => (
              <div
                key={d.id}
                className="flex items-center justify-between gap-2 p-2 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)]"
              >
                <div className="min-w-0">
                  <div className="font-medium truncate">{d.model ?? 'Disco sem modelo'}</div>
                  <div className="text-[11px] text-[var(--text-muted)]">
                    {d.mediaType} • {d.busType ?? 'Barramento desconhecido'}
                  </div>
                </div>
                <span className="text-[11px] px-2 py-0.5 rounded bg-[var(--bg-surface)] text-[var(--success)] shrink-0">
                  {d.healthStatus ?? UNAVAILABLE}
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="card p-4 space-y-3">
          <h3 className="text-sm font-semibold flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[var(--accent)]" />
            Orientação Segura de BIOS / UEFI
          </h3>
          <p className="text-xs text-[var(--text-secondary)]">
            Ajustes de firmware devem ser feitos exclusivamente na BIOS/UEFI da placa-mãe. O CoreShift nunca modifica firmware.
          </p>
          <ul className="space-y-2 text-xs text-[var(--text-secondary)]">
            <li className="p-2.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] flex items-start gap-2">
              <Info className="w-4 h-4 text-[var(--accent)] shrink-0 mt-0.5" />
              <div>
                <span className="font-semibold text-[var(--text-primary)]">XMP / DOCP / EXPO:</span> verifique na aba{' '}
                <em>Memória RAM</em> se a frequência atual corresponde à especificação dos módulos. Se estiver em 2133/4800 MHz
                padrão JEDEC, ative o perfil XMP/EXPO na BIOS.
              </div>
            </li>
            <li className="p-2.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] flex items-start gap-2">
              <Info className="w-4 h-4 text-[var(--accent)] shrink-0 mt-0.5" />
              <div>
                <span className="font-semibold text-[var(--text-primary)]">Resizable BAR / Smart Access Memory:</span>{' '}
                requer UEFI puro (CSM desativado) e <em>Above 4G Decoding</em> habilitado na BIOS.
              </div>
            </li>
            <li className="p-2.5 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] flex items-start gap-2">
              <Info className="w-4 h-4 text-[var(--accent)] shrink-0 mt-0.5" />
              <div>
                <span className="font-semibold text-[var(--text-primary)]">TPM 2.0 e Secure Boot:</span> necessários para
                Windows 11 e sistemas anticheat modernos. Confira o status real em <em>Diagnóstico &gt; Proteções do PC</em>.
              </div>
            </li>
          </ul>
        </div>
      </div>
        </>
      )}
    </div>
  );
}
