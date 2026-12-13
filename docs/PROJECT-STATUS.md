# Status do Projeto — CoreShift

> **Última atualização**: 2026-12-13  
> **Versão atual**: `1.8.3` (22/22 módulos ativos + Deep Clean completo + validação estrita Authenticode + backup persistente de drivers fora de `%TEMP%`)  
> **Schema SQLite**: versão `9` (`schema_migrations`, `snapshots`, `inventory_captures`, `battery_samples`, `alert_rules`, `alert_events`, `game_profiles`, `benchmark_runs`, `gpu_driver_pending`, `driver_ignored_versions`, `driver_pending_reboot`, `deep_clean_quarantine`)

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
  - **Testes automatizados**: 207 testes passando em 48 suítes (`npm run typecheck`, `npm test` e `npm run build` verdes). Documentação completa em `docs/DRIVERS-COVERAGE-MATRIX.md`, `docs/DEBLOAT-COVERAGE.md` (v1.7.0), `docs/DEEP-CLEAN-AUDIT.md`, `docs/DEEP-CLEAN-PLAN.md`, `docs/DEEP-CLEAN-DRIVERS-BOUNDARY.md` e `docs/CODE-SIGNING-WINDOWS.md` (v1.8.3 Etapas 1–2: backup persistente de drivers em `userData/drivers-backup`, exclusões `coreshift-*` + `minAgeHours: 24` na Limpeza, confiança explícita Fabricante vs WHQL em `.cat` e rebaixamento dos links Intel 403 para consulta manual).

## 2. Limitações conhecidas da v0.1.0

1. **Aplicação real bloqueada**: propositalmente desativada até a entrega do módulo de Backup e Restauração na v0.2.0.
2. **Temperatura de CPU/GPU e sensores proprietários**: na v0.1.0 são lidas apenas zonas térmicas ACPI expostas pelo Windows (muitos desktops retornam `null` / *"Não disponível"*). Sensores detalhados por núcleo e de GPU (temperatura/clocks/ventoinhas) exigem agente nativo opcional (ex.: integração auditada com LibreHardwareMonitor ou NVML/ADL/IGCL), planejado para a v0.4.0.
3. **Assinatura digital do instalador**: o instalador v0.1.0 ainda não é assinado com certificado EV/OV (Windows SmartScreen pode exibir aviso em máquinas novas até a assinatura de release).
4. **Vulnerabilidades transitivas em `devDependencies`**: `npm audit` reporta avisos transitivos apenas em `electron-builder` (`minimatch`/`tar` usados exclusivamente em tempo de empacotamento, nunca empacotados no aplicativo final).

## 3. Ambiente de desenvolvimento local

- Git portátil (MinGit 2.56.1) disponível em `f:\Teste\.tools\mingit\cmd\git.exe` (caso `git` não esteja no PATH).
- Use `npm.cmd` no PowerShell 5.1 se `npm.ps1` estiver bloqueado pela ExecutionPolicy.

## 4. Próximos passos (v0.2.0)

1. Implementar `src/core/backup/` com captura completa do estado original de Registro (existência, tipo, valor), serviços e energia, gravando snapshots em SQLite com SHA-256.
2. Implementar exportação/importação validada de backups e criação opcional de ponto de restauração do Windows.
3. Implementar `WindowsRegistryWriter` + verificação pós-aplicação + reversão individual e em lote + recuperação de falha parcial.
4. Habilitar `allowApply: true` somente após validação completa em testes automatizados e VM.
5. Implementar perfis predefinidos (Equilibrado, Gaming, Produtividade, Baixo consumo, Personalizado) com tela de revisão obrigatória.
