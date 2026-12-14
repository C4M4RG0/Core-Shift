import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  HardDrive,
  Info,
  RefreshCw,
  ShieldCheck,
  Terminal
} from 'lucide-react';
import type {
  AllowedToolUri,
  IntegrityCheckKind,
  IntegrityCheckResult,
  TrimStatusReport
} from '@shared/types/v050';
import {
  Button,
  List,
  ListRow,
  Panel,
  Tabs,
  Toast,
  type TabItem
} from '@renderer/components/ui';
import { formatDurationSec } from '@renderer/lib/format';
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

type ToolsTabId = 'utilities' | 'maintenance';

const TOOLS_TABS: readonly TabItem<ToolsTabId>[] = [
  { id: 'utilities', label: 'Utilitários e integridade' },
  { id: 'maintenance', label: 'Manutenção do sistema' }
];

export function ToolsPage() {
  const systemInfo = useAppStore((s) => s.systemInfo);
  const [tab, setTab] = useState<ToolsTabId>('utilities');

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
    } catch {
      setError('Não foi possível consultar o status de TRIM dos discos. Tente reverificar.');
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
    } catch {
      setError('Não foi possível abrir o atalho do Windows. Tente novamente.');
    }
  };

  const handleRunCheck = async (kind: IntegrityCheckKind) => {
    setRunningCheck(kind);
    setError(null);
    setCheckResult(null);
    try {
      const res = await window.coreshift.tools.runIntegrityCheck(kind);
      setCheckResult(res);
    } catch {
      setError('Não foi possível executar a verificação de integridade. Execute o CoreShift como Administrador.');
    } finally {
      setRunningCheck(null);
    }
  };

  return (
    <div className="flex flex-col gap-[var(--space-tabs-to-content)]">
      <Tabs ariaLabel="Seções de Ferramentas" items={TOOLS_TABS} activeId={tab} onChange={setTab} />

      {tab === 'maintenance' ? (
        <SystemMaintenanceTab />
      ) : (
        <>
          {error && <Toast tone="danger" message={error} onDismiss={() => setError(null)} />}

          <Panel title="Atalhos oficiais do Windows" padded={false}>
            <List ariaLabel="Atalhos oficiais do Windows" className="border-0">
              {SHORTCUTS.map((s) => (
                <ListRow key={s.uri} className="flex-wrap gap-3 py-2.5 px-4">
                  <div className="min-w-0 flex-1">
                    <div className="text-[12.5px] font-semibold text-[var(--text-primary)]">{s.label}</div>
                    <div className="text-[11px] text-[var(--text-secondary)]">{s.description}</div>
                  </div>
                  <Button
                    size="sm"
                    variant="secondary"
                    icon={<ExternalLink className="w-3.5 h-3.5" />}
                    onClick={() => void handleOpenUri(s.uri)}
                  >
                    Abrir
                  </Button>
                </ListRow>
              ))}
            </List>
          </Panel>

          <Panel
            title="Verificação de integridade do Windows (somente leitura)"
            description="Executa apenas verificações não destrutivas (sfc /verifyonly, DISM /CheckHealth e /ScanHealth). Exige privilégios de Administrador."
            className="space-y-3"
          >
            <div className="flex items-center gap-2 flex-wrap">
              <Button
                size="sm"
                variant="secondary"
                loading={runningCheck === 'dism-check'}
                disabled={runningCheck !== null && runningCheck !== 'dism-check'}
                icon={<Terminal className="w-3.5 h-3.5" />}
                onClick={() => void handleRunCheck('dism-check')}
              >
                {runningCheck === 'dism-check' ? 'Executando DISM /CheckHealth…' : 'Executar DISM /CheckHealth'}
              </Button>
              <Button
                size="sm"
                variant="secondary"
                loading={runningCheck === 'dism-scan'}
                disabled={runningCheck !== null && runningCheck !== 'dism-scan'}
                icon={<Terminal className="w-3.5 h-3.5" />}
                onClick={() => void handleRunCheck('dism-scan')}
              >
                {runningCheck === 'dism-scan' ? 'Executando DISM /ScanHealth…' : 'Executar DISM /ScanHealth'}
              </Button>
              <Button
                size="sm"
                variant="secondary"
                loading={runningCheck === 'sfc-verify'}
                disabled={runningCheck !== null && runningCheck !== 'sfc-verify'}
                icon={<Terminal className="w-3.5 h-3.5" />}
                onClick={() => void handleRunCheck('sfc-verify')}
              >
                {runningCheck === 'sfc-verify' ? 'Executando SFC /verifyonly…' : 'Executar SFC /verifyonly'}
              </Button>
            </div>

            {checkResult && (
              <div className="space-y-2">
                <div
                  className={`p-3 rounded-[var(--radius-control)] border bg-[var(--bg-elevated)] text-[12.5px] flex items-start gap-2 ${
                    checkResult.ok
                      ? 'border-[var(--ok)]'
                      : checkResult.requiresAdmin
                        ? 'border-[var(--warn)]'
                        : 'border-[var(--danger)]'
                  }`}
                >
                  {checkResult.ok ? (
                    <CheckCircle2 className="w-4 h-4 text-[var(--ok)] shrink-0 mt-0.5" aria-hidden="true" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 text-[var(--warn)] shrink-0 mt-0.5" aria-hidden="true" />
                  )}
                  <div>
                    <div className="font-semibold text-[var(--text-primary)]">{checkResult.summary}</div>
                    <div className="text-[11px] text-[var(--text-muted)] tabular-nums mt-0.5">
                      Código: <span className="mono-num">{checkResult.exitCode}</span> • Duração:{' '}
                      {formatDurationSec(checkResult.durationMs, 1)}
                    </div>
                  </div>
                </div>
                {checkResult.output && (
                  <pre className="p-3 rounded-[var(--radius-control)] bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[11px] text-[var(--text-secondary)] overflow-x-auto max-h-56 mono-num whitespace-pre-wrap">
                    {checkResult.output}
                  </pre>
                )}
              </div>
            )}
          </Panel>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <Panel
              title="TRIM e saúde dos discos"
              actions={
                <Button
                  size="sm"
                  variant="ghost"
                  loading={loadingTrim}
                  icon={<RefreshCw className={`w-3.5 h-3.5 ${loadingTrim ? 'animate-spin' : ''}`} />}
                  onClick={() => void loadTrim()}
                >
                  Reverificar
                </Button>
              }
              className="space-y-3"
            >
              <div className="grid grid-cols-2 gap-2.5 text-[12.5px]">
                <div className="p-2.5 rounded-[var(--radius-control)] bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
                  <div className="text-[11px] text-[var(--text-muted)]">TRIM (NTFS)</div>
                  <div className="font-semibold mt-0.5">
                    {trim?.ntfsTrimEnabled === null || trim?.ntfsTrimEnabled === undefined
                      ? UNAVAILABLE
                      : trim.ntfsTrimEnabled
                        ? 'Habilitado (recomendado)'
                        : 'Desabilitado'}
                  </div>
                </div>
                <div className="p-2.5 rounded-[var(--radius-control)] bg-[var(--bg-elevated)] border border-[var(--border-subtle)]">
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

              <List ariaLabel="Saúde dos discos">
                {(systemInfo?.disks ?? []).map((d) => (
                  <ListRow key={d.id} className="py-2">
                    <div className="min-w-0 flex items-center gap-2">
                      <HardDrive className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" aria-hidden="true" />
                      <div className="min-w-0">
                        <div className="text-[12.5px] font-medium truncate">{d.model ?? 'Disco sem modelo'}</div>
                        <div className="text-[11px] text-[var(--text-muted)]">
                          {d.mediaType} • {d.busType ?? 'Barramento desconhecido'}
                        </div>
                      </div>
                    </div>
                    <span className="text-[11px] px-2 py-0.5 rounded-[var(--radius-control)] bg-[var(--bg-elevated)] text-[var(--ok)] shrink-0">
                      {d.healthStatus ?? UNAVAILABLE}
                    </span>
                  </ListRow>
                ))}
              </List>
            </Panel>

            <Panel
              title="Orientação segura de BIOS / UEFI"
              description="Ajustes de firmware devem ser feitos exclusivamente na BIOS/UEFI da placa-mãe. O CoreShift nunca modifica firmware."
              className="space-y-2.5"
            >
              <List ariaLabel="Orientações de BIOS e UEFI">
                <ListRow className="items-start gap-2 text-[12.5px] text-[var(--text-secondary)]">
                  <Info className="w-4 h-4 text-[var(--accent)] shrink-0 mt-0.5" aria-hidden="true" />
                  <div>
                    <span className="font-semibold text-[var(--text-primary)]">XMP / DOCP / EXPO:</span> verifique na
                    aba <em>Memória RAM</em> se a frequência atual corresponde à especificação dos módulos. Se estiver
                    em 2133/4800 MHz padrão JEDEC, ative o perfil XMP/EXPO na BIOS.
                  </div>
                </ListRow>
                <ListRow className="items-start gap-2 text-[12.5px] text-[var(--text-secondary)]">
                  <Info className="w-4 h-4 text-[var(--accent)] shrink-0 mt-0.5" aria-hidden="true" />
                  <div>
                    <span className="font-semibold text-[var(--text-primary)]">
                      Resizable BAR / Smart Access Memory:
                    </span>{' '}
                    requer UEFI puro (CSM desativado) e <em>Above 4G Decoding</em> habilitado na BIOS.
                  </div>
                </ListRow>
                <ListRow className="items-start gap-2 text-[12.5px] text-[var(--text-secondary)]">
                  <ShieldCheck className="w-4 h-4 text-[var(--accent)] shrink-0 mt-0.5" aria-hidden="true" />
                  <div>
                    <span className="font-semibold text-[var(--text-primary)]">TPM 2.0 e Secure Boot:</span> necessários
                    para Windows 11 e sistemas anticheat modernos. Confira o status real em{' '}
                    <em>Diagnóstico &gt; Proteções do PC</em>.
                  </div>
                </ListRow>
              </List>
            </Panel>
          </div>
        </>
      )}
    </div>
  );
}
