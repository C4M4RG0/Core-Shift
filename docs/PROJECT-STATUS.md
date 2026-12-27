# Status do Projeto — CoreShift

> **Última atualização**: 2026-12-27  
> **Versão atual**: `3.0.4` (em andamento sobre `v3.0.3` commit `557d846`; Etapa 1 de 3 concluída: ponto de restauração que falha exige decisão, parada vale antes do primeiro item, falta de administrador explicada e driver instalado nunca aparece como falha)  
> **Versão anterior**: `3.0.3` (Etapas 1–4 concluídas sobre `v3.0.2` commit `09f9e86`: pasta temporária restrita pelo SID com `current-user-sid.ps1`, via PowerShell já permitido e sem novo executável; limpeza assistida e otimizações no aviso ao fechar; ping IPv6, quarentena que continua após arquivo bloqueado e WinGet com revalidação obrigatória; perfis de jogos restauram o `.exe` antigo antes de trocar ou remover, com reversão se algo falhar; `reg.exe` com código 0 e texto não reconhecido usa `registry-probe.ps1`; detecção de jogos informa as seções que falharam; Serviços e plano de energia só mudam depois que `OriginalValueStore` salva e confirma o valor original; restauração e parada confirmadas por nova consulta)  
> **Versão 3.0.2**: `3.0.2` (Etapas 1–4 concluídas sobre `v3.0.1` commit `7170960`: curingas no `ExcludeKey` do Winapp2 e fluxo único de saída `ExitFlow`; resultado por texto e código em `sfc /verifyonly` e DISM `/CheckHealth`/`/ScanHealth`; trava nas remoções individuais e proteção do antivírus com leitura confirmada; `registry-probe.ps1` com parâmetros como dados e exclusão no Registro só com ausência confirmada)  
> **Versão 3.0.1**: `3.0.1` (Etapas 1–5 concluídas sobre `v3.0.0` commit `f8bd87e`: `reg.exe` pt-BR + sonda independente de idioma; códigos oficiais WinGet e mensagens reais SFC; exclusões Winapp2 acima da raiz; trava global `globalWindowsOpLock` em todos os 9 módulos exclusivos e `CloseConfirmationCoordinator`; Serviços PT-BR/EN-US + proteção antivírus fail-closed no main + ações/restaurar modo original na UI + fixtures PT/EN + matriz `docs/TEST-MATRIX.md` com 173 canais IPC)  
> **Schema SQLite**: versão `13` (`schema_migrations`, `snapshots`, `inventory_captures`, `battery_samples`, `alert_rules`, `alert_events`, `game_profiles`, `benchmark_runs`, `gpu_driver_pending`, `driver_ignored_versions`, `driver_pending_reboot`, `deep_clean_quarantine`, `debloat_snapshots`, `duplicate_removals`, `maintenance_runs`, `app_kv_state`)

Este documento permite que outro engenheiro ou agente de IA retome o desenvolvimento imediatamente sem reconstruir o histórico completo da conversa.

## 1. Concluído até o momento

- **Fundação v0.1.0**: estrutura Electron 45 + React 19 + TypeScript 7 + Vite 8 + Tailwind 4, segurança (Context Isolation, Sandbox, CSP, `app://coreshift`, Fuses, IPC Zod), hardware/monitoramento real, motor declarativo de otimização (somente detecção e simulação, `allowApply: false`), SQLite nativo (`node:sqlite`), bandeja e instalador NSIS.
- **Incremento Complementar 1 — Diagnóstico proativo (módulo *Diagnóstico* ativado)**:
  - **Central de Confiabilidade** (`src/core/diagnostics/reliability.ts`, `scripts/powershell/reliability-events.ps1`): consulta somente leitura via `Get-WinEvent` (Application 1000/1002; System Kernel-Power 41, EventLog 6008, BugCheck/WER 1001; Disk/NTFS/storahci/stornvme/WHEA), deduplicação, agrupamento, linha do tempo paginada, filtros, correlações temporais sem inferência indevida de causalidade e exportação com prévia configurável.
  - **Inventário e mudanças externas** (`src/core/diagnostics/inventory.ts`, migração SQLite v2 `inventory_captures`): capturas manuais reaproveitando `HardwareCollector` + `powercfg` (+ drivers opcionais), comparação entre duas capturas com intervalo exato, atribuição externa vs. CoreShift, exclusão local e proteção contra falsos positivos de remoção em massa em leituras parciais.
  - **Histórico de atualizações e drivers** (`src/core/diagnostics/updates-drivers.ts`, `scripts/powershell/updates-drivers.ps1`): consulta somente leitura via Windows Update Agent COM, `Win32_QuickFixEngineering` e `Win32_PnPSignedDriver`, link oficial Microsoft validado, comparação de versões de drivers entre capturas e cruzamento de proximidade temporal com falhas (sem afirmar causalidade).
  - **Histórico de bateria e suspensão** (`src/core/diagnostics/battery-sleep.ts`, `scripts/powershell/battery-sleep.ps1`, módulo *Energia*): saúde/desgaste de bateria (tratando desktop sem bateria, zero inválido, dados ausentes e troca de bateria), tendência histórica em SQLite v3 (`battery_samples`) e sessões de suspensão/retomada com fontes de ativação.
  - **Alertas locais configuráveis** (`src/core/diagnostics/alerts-engine.ts`, SQLite v4 `alert_rules`/`alert_events`, aba *Alertas locais* em *Diagnóstico* + bandeja + *Configurações*): regras persistentes com duração mínima, cooldown, recuperação, tratamento de sensor indisponível e ativação explícita em segundo plano.
  - **Verificação das proteções do PC** (`src/core/diagnostics/protections.ts`, `scripts/powershell/protections-check.ps1`, aba *Proteções do PC* em *Diagnóstico*): leitura de Secure Boot, TPM, BitLocker, Firewall e Defender distinguindo permissão insuficiente de desabilitado, sem chaves/segredos e com allowlist fechada de URIs do Windows Settings.
  - **Pacote de suporte** (`src/core/diagnostics/support-bundle.ts`, aba *Pacote de suporte* em *Diagnóstico*): geração local de `report.md`, `bundle.json` e `logs.txt` com prévia editável por categoria/intervalo e ocultação uniforme por padrão de identificadores, caminhos pessoais, rede, argumentos e segredos.
  - **Perfil de desempenho do próprio CoreShift** (`src/core/diagnostics/self-profiler.ts`, integrado em *Configurações*): histórico de CPU/RAM do processo principal e auxiliares, comparação janela aberta vs. oculta/minimizada, suspensão/redução de coletas visuais quando oculto, detecção de coletas excedentes e retenção limitada.
- **Versão 0.2.0 — Backup, Restauração e Aplicação Segura**:
  - `BackupService` (`src/core/backup/backup-service.ts`): snapshots SHA-256 obrigatórios antes de aplicar, reversão individual e em lote, comparação com detecção de alterações externas, exportação e importação validada `.json`.
  - `WindowsRegistryWriter` + `OptimizationEngine.apply`/`revertSnapshot`: escrita controlada via `reg.exe`, verificação imediata pós-escrita, rollback automático em falha parcial e confirmação explícita obrigatória.
  - Perfis predefinidos (`Equilibrado`, `Gaming`, `Produtividade`, `Baixo consumo`, `Personalizado`) e módulo **Privacidade** ativado no menu lateral.
- **Versão 0.3.0 — Gerenciamento do Windows**:
  - Ativados 6 novos módulos no menu lateral: **Processos**, **Serviços**, **Inicialização**, **Aplicativos**, **Debloat** e **Limpeza** (`src/core/processes/`, `src/core/services/`, `src/core/windows-mgmt/`, `src/renderer/pages/ManagementPages.tsx`), todos com listas de proteção, validação Zod e confirmação explícita.
- **Versão 0.4.0 — Modo Gaming**:
  - Ativado módulo **Gaming** no menu lateral (`src/core/gaming/gaming-service.ts`, `scripts/powershell/games-detect.ps1`, `src/shared/lib/bottleneck.ts`, `src/renderer/pages/GamingPage.tsx`).
  - Detecção somente leitura nas 7 plataformas (Steam, Epic, Xbox, GOG, EA, Ubisoft, Battle.net), perfis por jogo em SQLite v5 (`game_profiles`), gravação da preferência oficial de GPU em `HKCU\Software\Microsoft\DirectX\UserGpuPreferences`, alternância de planos de energia com restauração em 1 clique e análise ao vivo de gargalos sem prometer FPS fictício.
- **Versão 0.5.0 — Rede, Ferramentas e Benchmarks (21/21 módulos ativos)**:
  - Ativados os 3 módulos finais do menu lateral: **Rede e internet** (`NetworkService` + `network-info.ps1`, ping/jitter/perda, flush DNS, exportação com redação), **Ferramentas** (`ToolsService`, atalhos oficiais, TRIM via `fsutil`, SFC/DISM somente leitura e guia de BIOS) e **Benchmarks** (`BenchmarkService`, CPU ST/MT, RAM e armazenamento com histórico SQLite v6 e comparação antes/depois).
- **Versão 0.6.0 — Infraestrutura e Polimento**:
  - Workflows GitHub Actions (`ci.yml`, `release.yml`) e verificador de integridade `scripts/verify-release.mjs` (`npm run verify:release`).
  - Otimização de renderer com `React.lazy`, code-splitting (`vendor-react`, `vendor-charts`, `vendor-icons`) e `ErrorBoundary` por rota.
- **Versão 1.0.0 — Primeira Versão Estável**:
  - Auditoria final automatizada de segurança, Fuses, scripts somente leitura e contratos em `tests/release-audit.test.ts`.
  - Checklist formal de release documentado em `docs/RELEASE-CHECKLIST-1.0.0.md` e `README.md` atualizado.
  - **Melhorias pós-1.0.0**: desmarcação e bloqueio de seleção pós-aplicação em *Otimizações*/*Privacidade*, novo menu lateral interativo independente (`Sidebar.tsx` + `AppShell.tsx`), aba **Instalar essenciais** via WinGet em *Aplicativos* (16 pacotes verificados + scanner híbrido), aba **Atualizar aplicativos** via WinGet seletivo com trava de concorrência compartilhada (`WinGetQueueLock`), aba **Manutenção do sistema** em *Ferramentas*, aba **Drivers de vídeo** em *Placa de vídeo* (`src/core/gpu-drivers/`, SQLite v7), área **Drivers** (*Periféricos* e *Placa-mãe e componentes*, `src/core/drivers-center/`, `pnp-devices.ps1`, `pnputil` sem shell e SQLite v8) e identidade visual em 2 níveis com resolução segura de ícones e metadados nas 4 telas de aplicativos (`AppListItemCard.tsx`, `app-icon-resolver.ts`, `apps-list.ps1`).
  - **Testes automatizados**: 630 testes passando em 112 suítes na v3.0.3 (`npm run typecheck`, `npm test` e `npm run build` verdes, Electron `45.8.2`; `npm audit` aponta 7 avisos moderados apenas na cadeia do `electron-builder`, usada só para gerar o instalador). Documentação completa em `docs/DRIVERS-COVERAGE-MATRIX.md`, `docs/DEBLOAT-COVERAGE.md` (v1.7.0), `docs/DEEP-CLEAN-AUDIT.md`, `docs/DEEP-CLEAN-PLAN.md`, `docs/DEEP-CLEAN-DRIVERS-BOUNDARY.md` e `docs/CODE-SIGNING-WINDOWS.md` (v2.1.3 Etapa 1 concluída sobre `9df3049`).
  - **Estado do pipeline `assisted-inf` (decisão v1.9.0 Etapa 3)**: mantido intacto e coberto por testes (`tests/assisted-inf-package-etapa3.test.ts` e `tests/whql-catalog-trust-etapa2.test.ts`), porém **sem ofertas ativas** em `src/core/drivers-center/motherboard-catalog.ts`. Em verificação direta em 2026-12-13, as páginas oficiais de pacotes `.zip` IT Admin da Intel (`18231`, `16807`, `15084`) e `downloadmirror.intel.com` retornam HTTP 403 (WAF/anti-bot), a Realtek exige formulário/CAPTCHA com token temporário, a AMD distribui `.exe` e os demais fabricantes dependem de OEM ou Microsoft Update Catalog (`.cab`). O código não foi removido e permanecerá pronto caso algum fabricante disponibilize link direto `.zip` estável com SHA-256 verificável.
  - **Material Mica no Windows 11 (decisão v2.0.0 Etapa 5 — NÃO aplicar)**: avaliado `backgroundMaterial: 'mica'` em `src/main/windows/main-window.ts` (Electron 45 / Windows 11 build >= 22000). **Motivos para manter fundo sólido `--bg-base` / `--bg-surface`**: (1) o Mica exige `backgroundColor: '#00000000'` no Chromium, o que reintroduz risco de flash de composição na abertura, redimensionamento e alternância de transparência, desfazendo a proteção de `resolveWindowBackgroundColor` introduzida na Etapa 1; (2) exige fallback completo no Windows 10, com transparência do sistema desligada (`EnableTransparency = 0`), sessões RDP e modo de alto contraste (`nativeTheme.shouldUseHighContrastColors`), sem ganho funcional; (3) não há impacto na CSP, mas a superfície grafite/clara sólida já garante contraste WCAG AA (>= 4,5:1) previsível em 100% dos ambientes. Como melhoria nativa sem risco, `nativeTheme.themeSource` passou a ser sincronizado com `settings.theme` (`syncNativeThemeSource`) para que a barra de título nativa acompanhe os modos escuro, claro e sistema.

## 2. Limitações conhecidas da v0.1.0

1. **Aplicação real bloqueada**: propositalmente desativada até a entrega do módulo de Backup e Restauração na v0.2.0.
2. **Temperatura de CPU/GPU e sensores proprietários**: na v0.1.0 são lidas apenas zonas térmicas ACPI expostas pelo Windows (muitos desktops retornam `null` / *"Não disponível"*). Sensores detalhados por núcleo e de GPU (temperatura/clocks/ventoinhas) exigem agente nativo opcional (ex.: integração auditada com LibreHardwareMonitor ou NVML/ADL/IGCL), planejado para a v0.4.0.
3. **Assinatura digital do instalador**: o instalador v0.1.0 ainda não é assinado com certificado EV/OV (Windows SmartScreen pode exibir aviso em máquinas novas até a assinatura de release).
4. **Vulnerabilidades transitivas em `devDependencies`**: `npm audit` apresenta 0 vulnerabilidades críticas/altas (alerta alto em `tar` corrigido via override `^8.1.8`) e 11 avisos moderados apenas na árvore de empacotamento de `electron-builder@26.18.1` (`glob`/`minimatch`, usados exclusivamente em tempo de build e nunca empacotados no aplicativo final).

## 3. Pendente de validação em VM (não simulável com fidelidade total no host de desenvolvimento)

Por política de segurança, comandos reais de sistema nunca são executados na máquina de desenvolvimento durante os testes automatizados (que utilizam executores falsos, diretórios temporários e servidores HTTP locais). Os itens abaixo permanecem **pendentes de validação em VM Windows limpa com privilégios administrativos**:

1. **Manutenção do sistema real**: `DISM /Online /Cleanup-Image /RestoreHealth` (incluindo retorno `3010`), `sfc /scannow` (com e sem arquivos corrompidos em Windows pt-BR e en-US) e agendamento de `chkdsk /f` no próximo boot.
2. **Instalação real de drivers e aplicativos**: `pnputil /add-driver /install`, criação real de ponto de restauração via `Checkpoint-Computer`, `winget install` / `winget upgrade` com termos interativos e instaladores reais de GPU (NVIDIA/AMD/Intel).
3. **Escrita real no Registro e controle de serviços/energia**: aplicação e reversão real de otimizações em `HKLM`/`HKCU`, `sc.exe stop`/`start`/`config` em serviços reais (incluindo `delayed-auto`), `powercfg /setactive` e `UserGpuPreferences` com jogos instalados.
4. **Dispositivos físicos e nuvem**: detecção e bloqueio de disco externo USB físico real (`MSFT_Disk.BusType = 7`), arquivos OneDrive Files On-Demand reais (`Offline`/`Unpinned`) e interação real de bandeja/desligamento do Windows.

## 4. Pendências do mantenedor (fora do escopo automatizado)

As decisões abaixo dependem diretamente do mantenedor do projeto e não são alteradas automaticamente por agentes:

1. **Assinatura de código do instalador Windows**: requer decisão de custo e contratação de certificado (Azure Trusted Signing ou certificado OV/EV em HSM) conforme o roteiro em `docs/CODE-SIGNING-WINDOWS.md`.
2. **Licença do repositório**: o repositório no GitHub é público e não possui arquivo `LICENSE`, enquanto `package.json` declara `"license": "UNLICENSED"`. Cabe ao mantenedor decidir entre licença open source ou termos proprietários explícitos.
3. **Identidade e assinatura dos commits Git**: os commits históricos utilizam `dev@coreshift.local` (não vinculado a uma conta GitHub e sem assinatura GPG/SSH). Recomenda-se configurar e-mail verificado no GitHub e assinatura de commits localmente.
4. **Espaço em disco local em `release/`**: o diretório local `release/` acumula ~13 GB de instaladores e artefatos de versões anteriores já publicadas no GitHub Releases; a remoção de builds antigos fica a critério do mantenedor.

## 4. Ambiente de desenvolvimento local

- Git portátil (MinGit 2.56.1) disponível em `f:\Teste\.tools\mingit\cmd\git.exe` (caso `git` não esteja no PATH).
- Use `npm.cmd` no PowerShell 5.1 se `npm.ps1` estiver bloqueado pela ExecutionPolicy.

## 5. Próximos passos históricos (referência v0.2.0)

1. Implementar `src/core/backup/` com captura completa do estado original de Registro (existência, tipo, valor), serviços e energia, gravando snapshots em SQLite com SHA-256.
2. Implementar exportação/importação validada de backups e criação opcional de ponto de restauração do Windows.
3. Implementar `WindowsRegistryWriter` + verificação pós-aplicação + reversão individual e em lote + recuperação de falha parcial.
4. Habilitar `allowApply: true` somente após validação completa em testes automatizados e VM.
5. Implementar perfis predefinidos (Equilibrado, Gaming, Produtividade, Baixo consumo, Personalizado) com tela de revisão obrigatória.
