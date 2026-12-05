# Matriz de Cobertura — Expansão do Debloat e Preferências do CoreShift

> **Etapa:** Etapa 1 — Auditoria e mapeamento completo (sem alterações funcionais de código)  
> **Data:** 2026-12-04  
> **Commit analisado do CoreShift:** `97a8f58` (`v1.6.0`)  
> **Referência do Windows Unattend Generator (Christoph Schneegans):** commit `c112aa8` ([schneegans.de/windows/unattend-generator](https://schneegans.de/windows/unattend-generator/) · [cschneegans/unattend-generator](https://github.com/cschneegans/unattend-generator))

---

## 1. Resumo da Auditoria no CoreShift `v1.6.0`

### 1.1 Equivalências verificadas no código atual

| Módulo / Arquivo | O que já existe e foi confirmado no commit `97a8f58` | Limitações verificadas antes de declarar equivalência |
|---|---|---|
| `src/core/windows-mgmt/apps-manager.ts` + `scripts/powershell/apps-list.ps1` | Lista pacotes Appx/MSIX do usuário atual (`Get-AppxPackage`) e apps Win32 (HKLM/HKCU), resolve nome localizado (`AppxManifest.xml` + `Get-StartApps`), separa publicador amigável de certificado X.500, bloqueia remoção de 19 padrões protegidos (`PROTECTED_APP_PATTERNS`), remove exclusivamente Appx do usuário atual via `Remove-AppxPackage` e gera orientação segura de reinstalação (sem inventar `winget install`). | Ainda não inventaria **pacotes provisionados** (`Get-AppxProvisionedPackage`), **recursos opcionais** (`Get-WindowsOptionalFeature`), **capabilities** (`Get-WindowsCapability`) nem **políticas de visibilidade**. Remoção de Win32/OneDrive/Office não é automatizada neste gerenciador. |
| `src/optimizations/catalog.ts` + `src/core/optimization-engine/engine.ts` | 10 definições declarativas com detecção, simulação, compatibilidade por OS/build/edição, aplicação com snapshot obrigatório e reversão: `windows.visual.transparency`, `windows.visual.window-animations`, `windows.suggestions.start-menu`, `windows.suggestions.tips`, `windows.suggestions.settings-app`, `windows.privacy.advertising-id`, `windows.privacy.tailored-experiences`, `windows.privacy.activity-history`, `windows.search.disable-web-suggestions`, `windows.gaming.game-mode`, `windows.gaming.disable-game-dvr`, `windows.gaming.hags-check` (somente detecção). | `RegistryChangeSpec.valueType` suporta atualmente apenas `REG_DWORD` e `REG_SZ`. Não há suporte ainda a `REG_BINARY` (necessário para `UserPreferencesMask` em efeitos visuais individuais) nem escrita explícita de valor padrão `(Default)` (`/ve` no `reg.exe`, usado no menu de contexto clássico do Windows 11). `restart: 'explorer'` é apenas informativo na UI (não reinicia o Explorer automaticamente). |
| `src/core/backup/backup-service.ts` | Snapshots em SQLite com hash SHA-256, `compareWithCurrent` para detectar drift externo, reversão individual/lote e importação/exportação `.json` (`coreshift-backup-v1`) sem execução automática na importação. | Reversão atual cobre exclusivamente entradas de Registro (`RegistryChangeSpec`). Remoção de pacotes Appx/recursos opcionais não é restaurável por snapshot de Registro — requer registro explícito de método oficial de reinstalação e aviso de irreversibilidade local. |
| `src/core/windows-mgmt/cleanup-manager.ts` | Limpeza com prévia de arquivos em `%TEMP%`, `%SystemRoot%\Temp`, relatórios WER arquivados e cache de miniaturas (`thumbcache_*.db`), com proteção `lstat` contra symlinks/junções. | Não cobre `Windows.old` (que exige `cleanmgr` / Storage Sense / elevação dedicada). |
| `src/core/tools/tools-service.ts` + `src/shared/constants/ipc-channels.ts` | Atalhos oficiais via `tools:open-uri` (allowlist fechada de URIs `ms-settings:`), verificação TRIM (`fsutil`), integridade somente leitura (`SFC /verifyonly`, `DISM /CheckHealth`, `/ScanHealth`), mais aba *Manutenção do sistema* (`DISM /RestoreHealth`, `sfc /scannow`, `chkdsk`). | Sem controle direto de idioma/região, contas, ativação ou políticas administrativas avançadas (mantidos em atalhos oficiais do Windows). |
| `src/core/diagnostics/protections.ts` | Leitura somente leitura de Secure Boot, TPM, BitLocker, Firewall e Windows Defender, com atalhos oficiais de Settings. | Propositalmente somente leitura; nenhuma operação de desativação de segurança é permitida. |

### 1.2 Legenda de classificação

- **Já existe**: Funcionalidade equivalente já implementada e verificada no CoreShift `1.6.0` (eventualmente com nota de equivalência parcial).
- **Implementar**: Elegível para implementação explícita, segura e reversível (ou com confirmação própria) em rodadas futuras (2A, 2B, 3A ou 3B).
- **Somente inventário**: Exibir estado atual, detecção ou link oficial para o administrador/usuário, sem execução automatizada pelo Debloat.
- **Somente Windows Setup**: Exclusivo de instalação limpa (`autounattend.xml` / Windows PE / OOBE); não aplicável a um Windows já instalado.
- **Fora do escopo**: Afeta segurança crítica, integridade, ativação, políticas destrutivas ou execução arbitrária de scripts/XML — explicitamente bloqueado no CoreShift.

---

## 2. Matriz Completa das Áreas do Formulário (Unattend Generator `c112aa8`)

### 2.1 Controles do formulário, presets e exportação

| Opção original | Equivalente atual no CoreShift | Tratamento no CoreShift | Windows / Edição / Build | Escopo | Risco | Dependências | Evidência | Método de recuperação | Teste |
|---|---|---|---|---|---|---|---|---|---|
| Importar `autounattend.xml` existente | Nenhum (há `backup:import` para snapshots JSON `coreshift-backup-v1`) | **Implementar** (preset JSON próprio de seleção Debloat, esquema fechado, sem auto-execução) | Win10/11 (todas) | App (local) | Baixo | Zod schema fechado | `BackupService.importSnapshotJson` como referência | Descartar seleção importada antes de aplicar | Unitário: schema válido/inválido e garantia de zero execução |
| Restaurar valores padrão do formulário | Desmarcar todos (itens abrem desmarcados por padrão) | **Já existe** (padrão da UI de otimizações/essenciais) | Win10/11 (todas) | App (UI) | Baixo | Nenhuma | `ManagementPages.tsx` / `OptimizationsPage.tsx` | Re-selecionar itens manualmente | Unitário/UI: estado inicial sem seleção |
| Seleção mínima / Preset de conta local | Perfis predefinidos (`Equilibrado`, `Gaming`, `Produtividade`, `Baixo consumo`) em Otimizações | **Implementar** (presets revisáveis próprios de Debloat, ex.: *Apps promocionais*, *Personalização*; conta local é **Somente Windows Setup**) | Win10/11 (todas) | App (UI) | Baixo | Catálogo de Debloat | `optimizations:profiles` | Desmarcar ou reverter snapshot | Unitário: aplicação de preset apenas seleciona, nunca executa |
| Favoritos / Bookmarks de URL do formulário | Nenhum | **Fora do escopo** (recurso exclusivo da página web) | N/A | Web | N/A | N/A | Formulário web `schneegans.de` | N/A | N/A |
| Visualização, download `.xml`, geração de `.iso` e nome de exportação | Exportação de snapshot JSON (`backup:export`) | **Somente Windows Setup** (XML/ISO de instalação); exportar/importar seleção Debloat em JSON próprio | N/A | Setup / App | Baixo | Nenhuma | `BackupService.exportSnapshotJson` | N/A | Unitário: roundtrip JSON de seleção |

---

### 2.2 Região, idioma, teclados/IME e localização

> **Nota sobre listas parametrizadas:** O formulário do gerador oferece seletores parametrizados para *Display Language* (centenas de tags BCP-47), *User Locale / Format*, *System Locale*, *GeoID / Home Location* e múltiplos layouts de teclado/IME (incluindo fallback secundário/terciário). Em um Windows já instalado, alterar esses pacotes/teclados via Debloat pode quebrar a digitação e o idioma do usuário.

| Opção original | Equivalente atual no CoreShift | Tratamento no CoreShift | Windows / Edição / Build | Escopo | Risco | Dependências | Evidência | Método de recuperação | Teste |
|---|---|---|---|---|---|---|---|---|---|
| Idioma de exibição (`UILanguage`), idioma de fallback e pacotes de idioma (lista BCP-47) | Nenhum (apenas leitura de locale no inventário) | **Somente inventário** + atalho oficial `ms-settings:regionlanguage` | Win10/11 (Home Single Language bloqueia troca) | Sistema / Usuário | Moderado | Pacotes LP/FOD | Documentação Microsoft `ms-settings:regionlanguage` | Reverter em Configurações > Hora e idioma | Unitário: validar URI na allowlist e preservar pacotes em uso |
| Formato regional (`UserLocale`), localidade do sistema (`SystemLocale`) e localização geográfica (`GeoID`) | Nenhum | **Somente inventário** + atalho `ms-settings:regionformatting` | Win10/11 (todas) | Usuário / Sistema | Baixo | Nenhuma | `ms-settings:regionformatting` | Reverter em Configurações > Região | Unitário: allowlist URI |
| Layouts de teclado / IME (lista parametrizada multi-teclado) | Nenhum | **Somente inventário** (preservar teclados ativos; atalho `ms-settings:regionlanguage`) | Win10/11 (todas) | Usuário | Moderado | Nenhum | Preservação de entrada do usuário | Reverter em Configurações > Idioma | Unitário: nunca remover layout ativo |

---

### 2.3 Windows PE, imagem e particionamento

> **Nota sobre listas parametrizadas:** Inclui seletores de arquiteturas (`amd64`, `arm64`, `x86`), edições de imagem (`Home`, `Pro`, `Enterprise`, `Education`, `LTSC`), esquemas de partição (GPT/UEFI, MBR/BIOS, tamanho de EFI/MSR/WinRE/Recovery), chaves genéricas/KMS/MAK e injeção de drivers/MSU/OEM no WIM/Setup.

| Opção original | Equivalente atual no CoreShift | Tratamento no CoreShift | Windows / Edição / Build | Escopo | Risco | Dependências | Evidência | Método de recuperação | Teste |
|---|---|---|---|---|---|---|---|---|---|
| Modo interativo do Setup, seleção de edição/imagem (`ImageInstall`) e arquitetura (`amd64`/`arm64`/`x86`) | Nenhum | **Somente Windows Setup** | WinPE / Setup | Instalação limpa | N/A | Mídia de instalação | `autounattend.xml` (`windowsPE`) | N/A | N/A |
| Compact OS (`CompactOsMode`) | Nenhum | **Somente inventário** (consulta `compact /compactos:query`, fora do executor Debloat) | Win10/11 (todas) | Sistema | Moderado | `compact.exe` | Documentação Microsoft Compact OS | `compact /compactos:never` | Fixture de leitura (se incluído em Ferramentas futuras) |
| Chaves de produto, ativação e pular chave (`ProductKey`) | Nenhum | **Fora do escopo** (ativação/licenciamento não é gerenciado pelo Debloat) | Win10/11 (todas) | Sistema | Alto | Licenciamento Windows | Política de segurança do CoreShift | Atalho `ms-settings:activation` | N/A |
| Particionamento automático/personalizado, GPT/MBR, WinRE e wipe de disco | Nenhum | **Somente Windows Setup** (destrutivo em SO em execução) | WinPE | Disco | Crítico | N/A | `DiskConfiguration` | N/A | N/A |
| Bypass de requisitos do Windows 11 (TPM 2.0, Secure Boot, RAM, CPU, Storage) | Leitura de TPM/Secure Boot em `protections.ts` | **Fora do escopo** / **Somente Windows Setup** (CoreShift não contorna requisitos de segurança/hardware) | Win11 Setup | Setup | Alto | `LabConfig` | `src/core/diagnostics/protections.ts` | N/A | N/A |
| Arquivo de paginação (`PageFile` tamanho fixo/automático/desativado) | Leitura de memória em `memory:details` | **Somente inventário** (atalho `sysdm.cpl` / Configurações avançadas; desativar paginação causa OOM/crash dumps quebrados) | Win10/11 (todas) | Sistema (HKLM) | Alto | Admin + reboot | Microsoft Learn Pagefile | Restaurar gerenciamento automático | N/A |
| Injeção de drivers, pacotes `.msu` e pastas `$OEM$` no Setup | Área **Drivers** (`drivers-center`) gerencia drivers pós-instalação | **Somente Windows Setup** (no SO instalado, usar módulo **Drivers** existente) | WinPE / Offline | Imagem | Alto | DISM / pnputil | `src/core/drivers-center/` | N/A | Já coberto em `tests/drivers-*.test.ts` |

---

### 2.4 Setup, OOBE, identificação e contas

| Opção original | Equivalente atual no CoreShift | Tratamento no CoreShift | Windows / Edição / Build | Escopo | Risco | Dependências | Evidência | Método de recuperação | Teste |
|---|---|---|---|---|---|---|---|---|---|
| Instalação sem rede (`BypassNRO` / pular conta Microsoft no OOBE) | Nenhum | **Somente Windows Setup** | Win11 OOBE | Setup | N/A | OOBE | `BypassNRO` | N/A | N/A |
| Visibilidade de janelas PowerShell durante o Setup (`Normal`/`Minimized`/`Hidden`) | Nenhum | **Somente Windows Setup** | Setup | Setup | N/A | N/A | Unattend Generator `ProcessAudit`/Setup | N/A | N/A |
| Remoção de arquivos sensíveis do Setup (`unattend.xml` em Panther) | Nenhum | **Somente Windows Setup** | Setup | Setup | N/A | N/A | `RemoveSensitiveFiles` | N/A | N/A |
| Desativar Narrador / acessibilidade no OOBE | Nenhum | **Somente Windows Setup** (acessibilidade em SO instalado é preservada) | Setup | Setup | Alto (acessibilidade) | N/A | OOBE | Atalho `ms-settings:easeofaccess-narrator` | N/A |
| Nome do computador (`ComputerName`) | Leitura em `system:info` | **Somente inventário** + atalho `ms-settings:about` (alterar hostname pode impactar rede/domínio) | Win10/11 (todas) | Sistema | Moderado | Admin + reboot | `ms-settings:about` | Renomear nas Configurações | Unitário: allowlist URI |
| Fuso horário (`TimeZone`) | Nenhum | **Somente inventário** + atalho `ms-settings:dateandtime` | Win10/11 (todas) | Sistema | Baixo | Nenhuma | `ms-settings:dateandtime` | Configurações > Data e hora | Unitário: allowlist URI |
| Contas locais, grupos, autologon (`AutoLogon`), expiração de senha e política de bloqueio de conta | Nenhum | **Fora do escopo** / **Somente Windows Setup** (preservar credenciais e políticas de segurança existentes) | Win10/11 (todas) | Sistema / Segurança | Crítico | SAM / LSA | Regra de segurança do CoreShift | N/A | N/A |

---

### 2.5 Explorador de Arquivos (Explorer)

| Opção original | Equivalente atual no CoreShift | Tratamento no CoreShift | Windows / Edição / Build | Escopo | Risco | Dependências | Evidência | Método de recuperação | Teste |
|---|---|---|---|---|---|---|---|---|---|
| Mostrar arquivos e pastas ocultos (`Hidden = 1`) | Nenhum | **Implementar** (Rodada 3A) | Win10/11 (19041+) | Usuário (`HKCU\...\Explorer\Advanced`) | Seguro | Nenhuma (refresh Explorer opcional) | Microsoft Docs `Folder Options` | Snapshot Registro (restaurar `Hidden = 2`) | Unitário + VM: detectar, simular, aplicar, reverter |
| Mostrar arquivos protegidos do sistema operacional (`ShowSuperHidden = 1`) | Nenhum | **Implementar** (Rodada 3A, marcado como *Moderado* com aviso de cuidado) | Win10/11 (19041+) | Usuário (`HKCU\...\Explorer\Advanced`) | Moderado | Nenhuma | `Explorer\Advanced\ShowSuperHidden` | Snapshot Registro (`ShowSuperHidden = 0`) | Unitário + VM: aplicar e reverter |
| Mostrar extensões de arquivos conhecidos (`HideFileExt = 0`) | Nenhum | **Implementar** (Rodada 3A) | Win10/11 (19041+) | Usuário (`HKCU\...\Explorer\Advanced`) | Seguro | Nenhuma | Microsoft Docs `HideFileExt` | Snapshot Registro (`HideFileExt = 1`) | Unitário + VM: aplicar e reverter |
| Menu de contexto clássico no Windows 11 (`CLSID\{86ca1aa0-34aa-4e8b-a509-50c905bae2a2}\InprocServer32` = `""`) | Nenhum | **Implementar** (Rodada 3A — requer suporte a valor `(Default)` `/ve` e exclusão da chave na reversão) | **Win11 apenas** (build 22000+) | Usuário (`HKCU\Software\Classes\CLSID\...`) | Moderado | Reinício do Explorer (`restart: 'explorer'`) | Comportamento documentado do shell Win11; bloqueado no Win10 | Remover chave `InprocServer32` / `CLSID\{86ca...}` via snapshot | Unitário (bloqueio em Win10) + VM Win11 aplicar/reverter |
| Mostrar/ocultar descrições pop-up de itens de pasta e área de trabalho (`ShowInfoTip`) | Nenhum | **Implementar** (Rodada 3A) | Win10/11 (19041+) | Usuário (`HKCU\...\Explorer\Advanced`) | Seguro | Nenhuma | `Explorer\Advanced\ShowInfoTip` | Snapshot Registro (`ShowInfoTip = 1`) | Unitário + VM |
| Abrir o Explorador de Arquivos em **Este Computador** (`LaunchTo = 1`) | Nenhum | **Implementar** (Rodada 3A) | Win10/11 (19041+) | Usuário (`HKCU\...\Explorer\Advanced`) | Seguro | Nenhuma | `Explorer\Advanced\LaunchTo` (1 = Este Computador, 2 = Acesso Rápido/Início) | Snapshot Registro (`LaunchTo = 2` ou exclusão) | Unitário + VM Win10/Win11 |
| Habilitar comando **Finalizar tarefa** no menu da barra de tarefas (`TaskbarDeveloperSettings\TaskbarEndTask = 1`) | Existe encerramento de processos no módulo **Processos** (separado) | **Implementar** (Rodada 3A — como preferência de interface, separada da ação de encerrar processos; requer Win11 23H2+/22621+) | **Win11** (build 22621+ / 23H2+) | Usuário (`HKCU\...\Explorer\Advanced\TaskbarDeveloperSettings`) | Seguro | Compatibilidade por build Win11 | Configurações > Sistema > Para desenvolvedores > Finalizar tarefa | Snapshot Registro (`TaskbarEndTask = 0` ou exclusão) | Unitário (bloqueio Win10/builds antigos) + VM Win11 |

---

### 2.6 Menu Iniciar e Barra de Tarefas

| Opção original | Equivalente atual no CoreShift | Tratamento no CoreShift | Windows / Edição / Build | Escopo | Risco | Dependências | Evidência | Método de recuperação | Teste |
|---|---|---|---|---|---|---|---|---|---|
| Aparência da caixa de pesquisa (`SearchboxTaskbarMode`: oculto `0`, ícone `1`, caixa `2`, ícone+rótulo `3`) | Nenhum | **Implementar** (Rodada 3A) | Win10 (0/1/2) e Win11 (0/1/2/3 — modo `3` só Win11 22621+) | Usuário (`HKCU\...\Search`) | Seguro | Diferença de valores suportados Win10 vs Win11 | `HKCU\Software\Microsoft\Windows\CurrentVersion\Search\SearchboxTaskbarMode` | Snapshot Registro | Unitário (validação por build) + VM |
| Ícones fixados na barra de tarefas (`LayoutModification.xml` / TaskbarLayout) | Nenhum | **Somente inventário** / **Somente Windows Setup** (preservar pins do usuário; reversão de XML de layout em perfil existente não é garantida) | Win10 vs Win11 (formatos diferentes) | Usuário / DefaultUser | Moderado | Explorer | Microsoft Learn Taskbar Layout | Não altera pins existentes | Documentado |
| Ocultar botão **Widgets** (`TaskbarDa = 0`) | Nenhum | **Implementar** (Rodada 3A — preferência HKCU; não desabilita política global sem aviso) | **Win11** (build 22000+) | Usuário (`HKCU\...\Explorer\Advanced`) | Seguro | Apenas Win11 | `Explorer\Advanced\TaskbarDa` | Snapshot Registro (`TaskbarDa = 1`) | Unitário (bloqueio Win10) + VM Win11 |
| Alinhar barra de tarefas à esquerda (`TaskbarAl = 0`) | Nenhum | **Implementar** (Rodada 3A) | **Win11** (build 22000+) | Usuário (`HKCU\...\Explorer\Advanced`) | Seguro | Apenas Win11 | `Explorer\Advanced\TaskbarAl` (0 = esquerda, 1 = centro) | Snapshot Registro (`TaskbarAl = 1`) | Unitário (bloqueio Win10) + VM Win11 |
| Ocultar botão **Visão de tarefas** (`ShowTaskViewButton = 0`) | Nenhum | **Implementar** (Rodada 3A) | Win10/11 (19041+) | Usuário (`HKCU\...\Explorer\Advanced`) | Seguro | Nenhuma | `Explorer\Advanced\ShowTaskViewButton` | Snapshot Registro (`ShowTaskViewButton = 1`) | Unitário + VM |
| Sempre mostrar todos os ícones na bandeja do sistema (`EnableAutoTray = 0`) | Nenhum | **Implementar** (Rodada 3A — comportamento confiável no Win10; no Win11 22H2+ a bandeja mudou para `NotifyIconSettings` por app, validar por build) | **Win10** (19041–19045); limitado no Win11 22621+ | Usuário (`HKCU\...\Explorer`) | Seguro | Restringir ou avisar no Win11 22H2+ | `HKCU\...\Explorer\EnableAutoTray` | Snapshot Registro (`EnableAutoTray = 1`) | Unitário (aviso/regra de build) + VM Win10 |
| Desativar sugestões web (Bing) na busca do Iniciar (`DisableSearchBoxSuggestions = 1`) | **`windows.search.disable-web-suggestions`** (`src/optimizations/catalog.ts`) | **Já existe** (reusar; requer reinício do Explorer para efeito imediato) | Win10/11 (19041+) | Usuário (`HKCU\SOFTWARE\Policies\Microsoft\Windows\Explorer`) | Moderado | Reinício do Explorer | Policy CSP Search (`DisableSearchBoxSuggestions`) | Snapshot Registro (deletar valor) | Já coberto em `tests/optimization-engine.test.ts` |
| Layout de blocos (Tiles) do Menu Iniciar do Windows 10 (`LayoutModification.xml`) | Nenhum | **Somente Windows Setup** (em SO instalado sobrescreve personalização do usuário) | Win10 apenas | DefaultUser / Perfil | Moderado | N/A | Microsoft Learn Start Layout Win10 | N/A | N/A |
| Pins do Menu Iniciar do Windows 11 (`start2.bin` / `ConfigureStartPins` JSON) | Nenhum | **Somente Windows Setup** (MDM/Provisioning; em SO instalado sem MDM a reversão de `start2.bin` é frágil e arrisca perder pins do usuário) | Win11 (22000+; Pro/Enterprise/Edu para CSP) | Usuário / MDM | Moderado | Edição Pro+ para CSP | Microsoft Learn Start Layout Win11 | N/A | N/A |

---

### 2.7 Ajustes de sistema e itens administrativos

| Opção original | Equivalente atual no CoreShift | Tratamento no CoreShift | Windows / Edição / Build | Escopo | Risco | Dependências | Evidência | Método de recuperação | Teste |
|---|---|---|---|---|---|---|---|---|---|
| Habilitar caminhos longos (`LongPathsEnabled = 1`) | Nenhum | **Implementar** (Rodada 3B — requer Admin) | Win10/11 (19041+) | Sistema (`HKLM\SYSTEM\CurrentControlSet\Control\FileSystem`) | Seguro | Admin | Microsoft Learn Maximum File Path Limitation | Snapshot Registro (`LongPathsEnabled = 0`) | Unitário + VM com elevação |
| Desativar sons do Windows (`Schemes\Apps\.Default` -> `.None`) | Nenhum | **Somente inventário** / atalho `mmsys.cpl` (altera dezenas de subchaves por evento; melhor via painel oficial ou implementação dedicada na 3B se comprovada reversão completa) | Win10/11 (todas) | Usuário (`HKCU\AppEvents\Schemes`) | Baixo | Múltiplas subchaves | `AppEvents\Schemes` | Restaurar esquema padrão | Avaliar na 3B |
| Desativar aceleração do mouse ("Aprimorar precisão do ponteiro": `MouseSpeed=0`, `MouseThreshold1=0`, `MouseThreshold2=0`) | Nenhum | **Implementar** (Rodada 3A — preferência reversível em Gaming/Sistema) | Win10/11 (19041+) | Usuário (`HKCU\Control Panel\Mouse`) | Seguro | Logoff/SystemParametersInfo | `Control Panel\Mouse` | Snapshot Registro (`1`, `6`, `10`) | Unitário + VM |
| Desativar sugestões de aplicativos / conteúdo promocional (`ContentDeliveryManager`) | **`windows.suggestions.start-menu`**, **`windows.suggestions.tips`**, **`windows.suggestions.settings-app`** | **Já existe** (verificar se vale complementar `SilentInstalledAppsEnabled` / `OemPreInstalledAppsEnabled` em revisão da 3A) | Win10/11 (19041+) | Usuário (`HKCU\...\ContentDeliveryManager`) | Seguro | Nenhuma | `src/optimizations/catalog.ts` | Snapshot Registro | Já coberto em testes |
| Desativar inicialização em segundo plano do Edge (`StartupBoostEnabled = 0` / `BackgroundModeEnabled = 0`) | Nenhum | **Implementar** (Rodada 3A/3B — política oficial do Edge; requer Admin para HKLM ou HKCU) | Win10/11 (Edge instalado) | Sistema/Usuário (`Policies\Microsoft\Edge`) | Seguro | Edge instalado | Microsoft Edge Policy Documentation | Snapshot Registro (remover política) | Unitário + VM |
| Ocultar primeira execução do Edge (`HideFirstRunExperience = 1`) | Nenhum | **Implementar** (Rodada 3B — baixa prioridade em PC já configurado, útil para novos perfis) | Win10/11 (Edge instalado) | Sistema (`HKLM\SOFTWARE\Policies\Microsoft\Edge`) | Seguro | Admin | Microsoft Edge Policy `HideFirstRunExperience` | Snapshot Registro (remover política) | Unitário |
| Desativar Inicialização Rápida (`HiberbootEnabled = 0`) | Nenhum (há leitura de suspensão em `battery-sleep`) | **Implementar** (Rodada 3B — requer Admin; útil em dual-boot/troubleshooting, pode aumentar tempo de boot) | Win10/11 (19041+) | Sistema (`HKLM\SYSTEM\CurrentControlSet\Control\Session Manager\Power`) | Moderado | Admin + Hibernação | Microsoft Learn Fast Startup | Snapshot Registro (`HiberbootEnabled = 1`) | Unitário + VM |
| Desativar timestamp de último acesso NTFS (`fsutil behavior set disablelastaccess`) | Nenhum (há leitura de TRIM em `ToolsService`) | **Somente inventário** (Win10/11 já gerencia automaticamente via `System Managed`; alterar em disco com backup incremental pode ter efeito colateral) | Win10/11 (todas) | Sistema | Moderado | Admin + reboot | `fsutil behavior query disablelastaccess` | `fsutil behavior set disablelastaccess 2` | Leitura em `ToolsService` |
| Entrada automática após reinício para concluir atualizações (`ARSO` / `DisableAutomaticRestartSignOn`) | Nenhum | **Implementar** (Rodada 3B — política oficial em `Winlogon` / Configurações > Contas > Opções de entrada) | Win10/11 (19041+) | Sistema (`HKLM\...\Policies\System`) | Moderado | Admin | Microsoft Learn ARSO | Snapshot Registro | Unitário |
| Ofertas de apps de hardware / instalação automática de apps de dispositivos (`PreventDeviceMetadataFromNetwork` / `DeviceInstall`) | Nenhum | **Somente inventário** (pode impedir download de apps legítimos de periféricos/impressoras) | Win10/11 | Sistema | Moderado | Admin | Documentação Windows Device Setup | Reverter política | Documentado |
| Limpeza de `Windows.old` | Módulo **Limpeza** (`CleanupManager`) já existe para temporários | **Implementar** (encaminhar para módulo **Limpeza** com detecção/prévia e aviso de que remove a opção de rollback de upgrade do Windows; nunca no Debloat silencioso) | Win10/11 (quando `C:\Windows.old` existe) | Sistema | Alto (irreversível) | Admin | `src/core/windows-mgmt/cleanup-manager.ts` | **Irreversível** (impede voltar à versão anterior do Windows) | Fixture + teste de aviso |
| Habilitar Área de Trabalho Remota (RDP) | Nenhum | **Somente inventário** / orientação administrativa (abre porta 3389 / superfície de ataque; requer Pro/Enterprise) | Win10/11 Pro/Enterprise (Home não tem servidor RDP) | Sistema / Rede | Alto | Admin + Firewall | Microsoft Learn RDP | Desativar em Configurações > Sistema > Área de Trabalho Remota | Documentado |
| Alterar ACLs de pastas / criar junções / política de execução PowerShell (`Set-ExecutionPolicy`) / desativar WPBT / auditoria de processos (`ProcessCreationIncludeCmdLine_Enabled`) | Nenhum | **Fora do escopo** (ACLs, ExecutionPolicy e WPBT afetam segurança/integridade) / **Somente inventário** para auditoria de processos | Win10/11 | Sistema / Segurança | Alto / Crítico | Admin | Princípios de segurança `AGENTS.md` | N/A | N/A |

---

### 2.8 Segurança e políticas

> **Regra inegociável:** O CoreShift **nunca** desativa ou enfraquece mecanismos de segurança do Windows. Todos os itens abaixo ficam fora do executor Debloat.

| Opção original | Equivalente atual no CoreShift | Tratamento no CoreShift | Windows / Edição / Build | Escopo | Risco | Dependências | Evidência | Método de recuperação | Teste |
|---|---|---|---|---|---|---|---|---|---|
| Desativar Windows Defender | Leitura de estado em `protections.ts` | **Fora do escopo** (protegido) | Win10/11 | Segurança | Crítico | Tamper Protection | `src/core/diagnostics/protections.ts` | N/A | Auditoria de segurança |
| Desativar SmartScreen / Smart App Control | Nenhum | **Fora do escopo** (Smart App Control desativado exige reinstalação do Windows para reativar) | Win10/11 | Segurança | Crítico | N/A | Microsoft Docs Smart App Control | Irreversível no SAC | Auditoria de segurança |
| Desativar UAC (Controle de Conta de Usuário) | Nenhum | **Fora do escopo** | Win10/11 | Segurança | Crítico | N/A | `AGENTS.md` | N/A | Auditoria de segurança |
| Desativar criptografia de dispositivo / BitLocker | Leitura de estado em `protections.ts` | **Fora do escopo** (somente leitura em *Proteções do PC*) | Win10/11 | Segurança | Crítico | TPM | `src/core/diagnostics/protections.ts` | N/A | Já coberto em `tests/protections.test.ts` |
| Desativar / pausar permanentemente Windows Update | Histórico de updates em `updates-drivers.ts` | **Fora do escopo** | Win10/11 | Segurança | Crítico | `wuauserv` | `tests/management.test.ts` (serviço protegido) | N/A | Já coberto |
| Desativar Restauração do Sistema | Nenhum | **Fora do escopo** | Win10/11 | Recuperação | Alto | VSS | Política de reversibilidade | N/A | N/A |
| Desativar Integridade de Memória / Isolamento do Núcleo (HVCI/VBS) | Nenhum | **Fora do escopo** | Win10/11 | Segurança | Crítico | Virtualização | Microsoft Docs Core Isolation | N/A | N/A |
| Configurar AppLocker / WDAC | Nenhum | **Somente inventário** / orientação para administradores (exige Enterprise/Education) | Win10/11 Enterprise/Edu | Segurança | Alto | Serviço `AppIDSvc` | Microsoft Learn AppLocker | N/A | N/A |

---

### 2.9 Efeitos visuais

> **Nota técnica importante:** No Windows, os 4 presets (*Deixar o Windows escolher*, *Melhor aparência*, *Melhor desempenho*, *Personalizado*) controlam `VisualFXSetting` (`0`/`1`/`2`/`3`), enquanto vários efeitos individuais são bits dentro de `HKCU\Control Panel\Desktop\UserPreferencesMask` (`REG_BINARY`) além de chaves `REG_DWORD`/`REG_SZ` específicas. O motor atual do CoreShift ainda não suporta edição bit-a-bit em `REG_BINARY`, sendo pré-requisito para ativar os efeitos individuais baseados nessa máscara.

| Opção original | Equivalente atual no CoreShift | Tratamento no CoreShift | Windows / Edição / Build | Escopo | Risco | Dependências | Evidência | Método de recuperação | Teste |
|---|---|---|---|---|---|---|---|---|---|
| Presets de Efeitos Visuais (`VisualFXSetting`: 0=Auto, 1=Aparência, 2=Desempenho, 3=Personalizado) | Nenhum | **Implementar** (Rodada 3B — preservar acessibilidade, ex.: suavização de fontes) | Win10/11 (19041+) | Usuário (`HKCU\...\Explorer\VisualEffects`) | Baixo | Logoff/SystemParametersInfo | `VisualEffects\VisualFXSetting` | Snapshot Registro | Unitário + VM |
| Animar janelas ao minimizar e maximizar (`MinAnimate`) | **`windows.visual.window-animations`** (`src/optimizations/catalog.ts`) | **Já existe** | Win10/11 (19041+) | Usuário (`HKCU\Control Panel\Desktop\WindowMetrics`) | Seguro | Logoff | `src/optimizations/catalog.ts` | Snapshot Registro (`MinAnimate = "1"`) | Já coberto |
| Animações na barra de tarefas (`TaskbarAnimations`) | Nenhum | **Implementar** (Rodada 3A) | Win10/11 (19041+) | Usuário (`HKCU\...\Explorer\Advanced`) | Seguro | Nenhuma | `Explorer\Advanced\TaskbarAnimations` | Snapshot Registro (`1`) | Unitário + VM |
| Habilitar Peek (`EnableAeroPeek`) | Nenhum | **Implementar** (Rodada 3A) | Win10/11 (19041+) | Usuário (`HKCU\Software\Microsoft\Windows\DWM`) | Seguro | Nenhuma | `DWM\EnableAeroPeek` | Snapshot Registro (`1`) | Unitário + VM |
| Mostrar miniaturas em vez de ícones (`IconsOnly`) | Nenhum | **Implementar** (Rodada 3A) | Win10/11 (19041+) | Usuário (`HKCU\...\Explorer\Advanced`) | Seguro | Nenhuma | `Explorer\Advanced\IconsOnly` | Snapshot Registro (`0`) | Unitário + VM |
| Usar sombras subjacentes para rótulos de ícones na área de trabalho (`ListviewShadow`) | Nenhum | **Implementar** (Rodada 3A) | Win10/11 (19041+) | Usuário (`HKCU\...\Explorer\Advanced`) | Seguro | Nenhuma | `Explorer\Advanced\ListviewShadow` | Snapshot Registro (`1`) | Unitário + VM |
| Mostrar retângulo de seleção translúcido (`ListviewAlphaSelect`) | Nenhum | **Implementar** (Rodada 3A) | Win10/11 (19041+) | Usuário (`HKCU\...\Explorer\Advanced`) | Seguro | Nenhuma | `Explorer\Advanced\ListviewAlphaSelect` | Snapshot Registro (`1`) | Unitário + VM |
| Mostrar conteúdo da janela ao arrastar (`DragFullWindows`) | Nenhum | **Implementar** (Rodada 3A) | Win10/11 (19041+) | Usuário (`HKCU\Control Panel\Desktop`) | Seguro | Logoff | `Desktop\DragFullWindows` (`"1"`/`"0"`) | Snapshot Registro (`"1"`) | Unitário + VM |
| Usar fontes de tela com cantos arredondados (`FontSmoothing`) | Nenhum | **Somente inventário** / manter ativo por padrão (desativar degrada legibilidade e acessibilidade) | Win10/11 (19041+) | Usuário (`HKCU\Control Panel\Desktop`) | Moderado (legibilidade) | ClearType | `Desktop\FontSmoothing` | Restaurar `"2"` | Documentado |
| Salvar visualizações de miniaturas da barra de tarefas (`AlwaysHibernateThumbnails`) | Nenhum | **Implementar** (Rodada 3A) | Win10/11 (19041+) | Usuário (`HKCU\Software\Microsoft\Windows\DWM`) | Seguro | Nenhuma | `DWM\AlwaysHibernateThumbnails` | Snapshot Registro | Unitário |
| Efeitos baseados em `UserPreferencesMask` (`REG_BINARY`): animar controles internos, esmaecer/deslizar menus, dicas de ferramenta, sombra sob janelas, sombra sob ponteiro, expandir caixas de combinação, rolagem suave de listas | Nenhum | **Implementar** (Rodada 3B — depende de estender `RegistryWriter`/snapshot para operações bit-a-bit seguras em `REG_BINARY`) | Win10/11 (19041+) | Usuário (`HKCU\Control Panel\Desktop\UserPreferencesMask`) | Moderado | Suporte `REG_BINARY` + `SystemParametersInfo` | Microsoft Win32 `SPI_SET*` / `UserPreferencesMask` | Snapshot binário exato antes da alteração | Unitário (máscara de bits) + VM |

---

### 2.10 Ícones da área de trabalho e pastas no Menu Iniciar

| Opção original | Equivalente atual no CoreShift | Tratamento no CoreShift | Windows / Edição / Build | Escopo | Risco | Dependências | Evidência | Método de recuperação | Teste |
|---|---|---|---|---|---|---|---|---|---|
| Ícones especiais da área de trabalho (*Este Computador*, *Arquivos do Usuário*, *Rede*, *Lixeira*, *Painel de Controle*) em `HideDesktopIcons\NewStartPanel` | Nenhum | **Implementar** (Rodada 3A — 5 GUIDs oficiais `REG_DWORD` `0`/`1`, altamente reversível) | Win10/11 (19041+) | Usuário (`HKCU\...\Explorer\HideDesktopIcons\NewStartPanel`) | Seguro | Refresh desktop | GUIDs oficiais Microsoft Shell | Snapshot Registro | Unitário + VM |
| Atalho Edge na área de trabalho (`HideDesktopShortcut`) | Nenhum | **Somente inventário** (não remover atalhos arbitrariamente sem confirmação do usuário) | Win10/11 | Usuário / Public Desktop | Baixo | Nenhuma | Perfil local | Recriar atalho | Documentado |
| Pastas junto ao botão de energia no Menu Iniciar (*Configurações*, *Explorador*, *Documentos*, *Downloads*, *Música*, *Imagens*, *Vídeos*, *Rede*, *Pasta Pessoal*) | Nenhum | **Implementar** (Rodada 3B — no Win11 usa `Start_VisiblePlaces` / `CloudStore` binário; validar reversão comprovada por build antes de habilitar escrita; manter em inventário se formato variar) | Win10 vs Win11 (formatos diferentes; Win11 22621+ usa `Start\VisiblePlaces`) | Usuário (`HKCU\...\Start`) | Moderado | Diferença Win10/Win11 | `VisiblePlaces` / Configurações > Personalização > Iniciar > Pastas | Snapshot Registro (ou atalho `ms-settings:personalization-start-places`) | Validação em VM Win10 e Win11 |

---

### 2.11 Hosts e convidados de VM

| Opção original | Equivalente atual no CoreShift | Tratamento no CoreShift | Windows / Edição / Build | Escopo | Risco | Dependências | Evidência | Método de recuperação | Teste |
|---|---|---|---|---|---|---|---|---|---|
| Instalação automática de VirtualBox Guest Additions, VMware Tools, VirtIO/QEMU Guest Agent e Parallels Tools | Nenhum (detecção de chassi/hardware em `system:info`) | **Somente inventário** (detectar ambiente convidado de VM e exibir link oficial do fornecedor; fora do lote Debloat) | Win10/11 em VM | Sistema / Drivers | Moderado | Hypervisor detectado | Inventário WMI (`Win32_ComputerSystem`) | Desinstalar pelo painel de apps | Fixture WMI de VM |

---

### 2.12 WLAN e opções expressas de privacidade

| Opção original | Equivalente atual no CoreShift | Tratamento no CoreShift | Windows / Edição / Build | Escopo | Risco | Dependências | Evidência | Método de recuperação | Teste |
|---|---|---|---|---|---|---|---|---|---|
| Configuração Wi-Fi no Setup (SSID, segurança, senha/chave) | Leitura de adaptadores em **Rede e internet** (`network-info.ps1`) | **Somente Windows Setup** / **Fora do escopo** (SSID e senhas nunca entram em presets ou logs) | Setup | Rede | Alto (credenciais) | N/A | Regra de privacidade | N/A | N/A |
| Opções expressas de privacidade — ID de publicidade | **`windows.privacy.advertising-id`** | **Já existe** | Win10/11 (19041+) | Usuário (`HKCU`) | Seguro | Nenhuma | `src/optimizations/catalog.ts` | Snapshot Registro | Já coberto |
| Opções expressas de privacidade — Experiências personalizadas | **`windows.privacy.tailored-experiences`** | **Já existe** | Win10/11 (19041+) | Usuário (`HKCU`) | Seguro | Nenhuma | `src/optimizations/catalog.ts` | Snapshot Registro | Já coberto |
| Opções expressas de privacidade — Histórico de atividades | **`windows.privacy.activity-history`** | **Já existe** | Win10/11 (19041+) | Sistema (`HKLM`) | Moderado | Admin | `src/optimizations/catalog.ts` | Snapshot Registro | Já coberto |
| Opções expressas de privacidade — Dados de diagnóstico opcionais (`AllowTelemetry`), localização, escrita à tinta/digitação | Nenhum (parcial nos 3 itens acima) | **Implementar** (Rodada 3A/3B — apenas chaves granulares suportadas por edição; ex.: `AllowTelemetry = 0` só funciona em Enterprise/LTSC/Edu; Home/Pro respeitam mínimo `1` = Obrigatório) | Win10/11 (**depende da edição** para nível 0) | Usuário / Sistema | Seguro/Moderado | Verificação de `editionId` | Microsoft Learn Configure Windows diagnostic data | Snapshot Registro | Unitário por edição (Home/Pro vs Enterprise/LTSC) |

---

### 2.13 Teclas e acessibilidade

| Opção original | Equivalente atual no CoreShift | Tratamento no CoreShift | Windows / Edição / Build | Escopo | Risco | Dependências | Evidência | Método de recuperação | Teste |
|---|---|---|---|---|---|---|---|---|---|
| Estado inicial de Caps Lock, Num Lock e Scroll Lock (`InitialKeyboardIndicators`) | Nenhum | **Implementar** (Rodada 3B — preferência individual explícita, fora de perfis automáticos) | Win10/11 (19041+) | Usuário (`HKCU\Control Panel\Keyboard`) | Seguro | Logoff | `InitialKeyboardIndicators` | Snapshot Registro | Unitário |
| Teclas de Aderência (Sticky Keys) e subopções (atalho Shift 5x, som ao pressionar) | Nenhum | **Somente inventário** ou preferência individual explícita (Rodada 3B — **nunca** em perfis automáticos para preservar acessibilidade) | Win10/11 (19041+) | Usuário (`HKCU\Control Panel\Accessibility\StickyKeys`) | Moderado (acessibilidade) | Nenhuma | `Accessibility\StickyKeys\Flags` | Snapshot Registro (`"510"`) | Unitário |

---

### 2.14 Personalização

| Opção original | Equivalente atual no CoreShift | Tratamento no CoreShift | Windows / Edição / Build | Escopo | Risco | Dependências | Evidência | Método de recuperação | Teste |
|---|---|---|---|---|---|---|---|---|---|
| Tema do Windows (`SystemUsesLightTheme`) e tema dos aplicativos (`AppsUseLightTheme`) | Nenhum | **Implementar** (Rodada 3B — respeitar políticas/ativação) | Win10/11 (19041+) | Usuário (`HKCU\...\Themes\Personalize`) | Seguro | Ativação do Windows (sem ativação, UI do Windows bloqueia mas Registro pode divergir) | `Themes\Personalize` | Snapshot Registro | Unitário + VM |
| Cor de destaque (`AccentColor` / `ColorizationColor`) e mostrar cor em Iniciar/barra (`ColorPrevalence`) e barra de título/bordas (`DWM\ColorPrevalence`) | Nenhum | **Implementar** (Rodada 3B) | Win10/11 (19041+) | Usuário (`HKCU\...\DWM` e `Personalize`) | Seguro | Nenhuma | `Themes\Personalize` + `DWM` | Snapshot Registro | Unitário + VM |
| Efeitos de transparência (`EnableTransparency`) | **`windows.visual.transparency`** (`src/optimizations/catalog.ts`) | **Já existe** | Win10/11 (19041+) | Usuário (`HKCU\...\Themes\Personalize`) | Seguro | Nenhuma | `src/optimizations/catalog.ts` | Snapshot Registro (`1`) | Já coberto |
| Papel de parede da área de trabalho (`Wallpaper`) e cor sólida | Nenhum | **Implementar** (Rodada 3B — somente imagens locais validadas por magic bytes/tamanho, sem URL externa) | Win10/11 (19041+) | Usuário (`HKCU\Control Panel\Desktop`) | Baixo | Validação de imagem + `SystemParametersInfo` | `Desktop\Wallpaper` | Snapshot caminho anterior | Unitário (validação imagem) + VM |
| Imagem da tela de bloqueio (`LockScreenImage`) | Nenhum | **Implementar** (Rodada 3B — atenção: política `PersonalizationCSP\LockScreenImagePath` exige **Enterprise/Education**; em Home/Pro usar apenas se método documentado for confirmado) | **Depende da edição** (CSP só Enterprise/Edu) | Sistema / Usuário | Moderado | Edição / Admin | Microsoft Learn Personalization CSP | Snapshot / Configurações > Tela de bloqueio | Unitário por edição |

---

### 2.15 Scripts por fase, reinício do Explorer e XML adicional

| Opção original | Equivalente atual no CoreShift | Tratamento no CoreShift | Windows / Edição / Build | Escopo | Risco | Dependências | Evidência | Método de recuperação | Teste |
|---|---|---|---|---|---|---|---|---|---|
| Scripts customizados por fase (`System`, `DefaultUser`, `FirstLogon`, `UserOnce`) em `.ps1`, `.cmd`, `.reg`, `.vbs` (slots parametrizados) | Nenhum | **Fora do escopo** / **Somente Windows Setup** (CoreShift proíbe scripts arbitrários vindos do renderer/usuário; apenas operações tipadas e revisadas) | Setup | Sistema / Usuário | Crítico | `AGENTS.md` §1.4 | `tests/release-audit.test.ts` | N/A | Já coberto por auditoria |
| Componentes XML adicionais (`unattend.xml` customizado) | Nenhum | **Fora do escopo** / **Somente Windows Setup** | Setup | Setup | Crítico | N/A | `autounattend.xml` | N/A | N/A |
| Reinício do Windows Explorer (`RestartExplorer.ps1`) após alterações de shell | Campo informativo `restart: 'explorer'` em `OptimizationDefinition` | **Implementar** (Rodada 3A — ação explícita e opcional confirmada pelo usuário para reiniciar `explorer.exe` de forma segura após ajustes de Explorer/Barra) | Win10/11 (19041+) | Usuário | Baixo (fecha janelas abertas do Explorer) | Nenhuma | `OptimizationDefinition.restart` | Explorer reinicia automaticamente | Unitário + VM |

---

## 3. Matriz do Catálogo de Aplicativos e Recursos (Etapa 2)

> **Regra de precisão:** O nome exibido no Unattend Generator não comprova a presença no Windows atual, o tipo do pacote nem a possibilidade de reinstalação. Cada item abaixo diferencia **Appx/MSIX do usuário atual**, **Provisionado**, **Win32**, **Optional Feature**, **Capability** e **Política de visibilidade**, e indica incertezas por build/edição.

### 3.1 Apps e utilitários (35 itens)

| Opção original | Equivalente atual no CoreShift | Tratamento no CoreShift | Windows / Edição / Build | Escopo | Risco | Dependências | Evidência | Método de recuperação | Teste |
|---|---|---|---|---|---|---|---|---|---|
| Visualizador 3D (`Microsoft.Microsoft3DViewer`) | Listado/removível se presente em `AppsManager` | **Implementar** (catálogo enriquecido 2A/2B) | Win10 (descontinuado/ausente no Win11 limpo) | Appx usuário + Provisionado | Seguro | Nenhuma | `Get-AppxPackage` | Microsoft Store (quando disponível) | Fixture presente/ausente |
| Pesquisa Bing (`Microsoft.BingSearch`) | Listado/removível se presente | **Implementar** (2A/2B) | Win11 23H2/24H2+ | Appx usuário + Provisionado | Seguro | Pode afetar integração web da busca | `Microsoft.BingSearch` | Microsoft Store / WinGet confirmado | Fixture |
| Calculadora (`Microsoft.WindowsCalculator`) | Listado/removível se presente | **Implementar** (2A/2B — aviso: utilitário básico) | Win10/11 | Appx usuário + Provisionado | Baixo | Nenhuma | `Microsoft.WindowsCalculator` | Microsoft Store (`9WZDNCRFHVN5`) | Fixture |
| Câmera (`Microsoft.WindowsCamera`) | Listado/removível se presente | **Implementar** (2A/2B) | Win10/11 | Appx usuário + Provisionado | Baixo | Hardware de webcam | `Microsoft.WindowsCamera` | Microsoft Store | Fixture |
| Clipchamp (`Clipchamp.Clipchamp`) | Listado/removível se presente | **Implementar** (2A/2B — elegível a preset *Apps promocionais*) | Win11 (22000+) | Appx usuário + Provisionado | Seguro | Nenhuma | `Clipchamp.Clipchamp` | Microsoft Store | Fixture |
| Relógio (`Microsoft.WindowsAlarms`) | Listado/removível se presente | **Implementar** (2A/2B) | Win10/11 | Appx usuário + Provisionado | Baixo | Alarmes/timers | `Microsoft.WindowsAlarms` | Microsoft Store | Fixture |
| Copilot (`Microsoft.Copilot` / `Microsoft.Windows.Ai.Copilot.Provider` + política) | Listado se presente como Appx | **Implementar** (2A/2B — varia muito por build Win11 23H2 vs 24H2: PWA/Appx + política `TurnOffWindowsCopilot`) | Win11 23H2/24H2+ (varia por região/build) | Appx usuário + Provisionado + Política | Baixo | Build/região | Pacote `Microsoft.Copilot` + Policy CSP | Microsoft Store / reverter política | Fixture por build |
| Cortana (`Microsoft.549981C3F5F10`) | Listado/removível se presente | **Implementar** (2A/2B — descontinuada no Win11 23H2+) | Win10 / Win11 antigo | Appx usuário + Provisionado | Seguro | Nenhuma | `Microsoft.549981C3F5F10` | Descontinuado pela Microsoft | Fixture ausente/presente |
| Dev Home (`Microsoft.Windows.DevHome`) | Listado/removível se presente | **Implementar** (2A/2B) | Win11 23H2/24H2 | Appx usuário + Provisionado | Seguro | Nenhuma | `Microsoft.Windows.DevHome` | Microsoft Store / WinGet | Fixture |
| Família (`MicrosoftCorporationII.MicrosoftFamily`) | Listado/removível se presente | **Implementar** (2A/2B) | Win11 | Appx usuário + Provisionado | Seguro | Controle parental (avisar se em uso) | `MicrosoftCorporationII.MicrosoftFamily` | Microsoft Store | Fixture |
| Hub de Feedback (`Microsoft.WindowsFeedbackHub`) | Listado/removível se presente | **Implementar** (2A/2B) | Win10/11 | Appx usuário + Provisionado | Seguro | Nenhuma | `Microsoft.WindowsFeedbackHub` | Microsoft Store | Fixture |
| Obter Ajuda (`Microsoft.GetHelp`) | Listado/removível se presente | **Implementar** (2A/2B — usado por solucionadores de problemas no Win11 23H2+) | Win10/11 | Appx usuário + Provisionado | Moderado (Win11 usa GetHelp como Troubleshooter) | Solução de problemas Win11 | `Microsoft.GetHelp` | Microsoft Store | Fixture + aviso de dependência |
| Email e Calendário (`microsoft.windowscommunicationsapps`) | Listado/removível se presente | **Implementar** (2A/2B — substituído pelo Outlook novo em 2024+) | Win10 / Win11 antigo | Appx usuário + Provisionado | Moderado (dados locais/contas) | Contas configuradas | `microsoft.windowscommunicationsapps` | Descontinuado (substituído por Outlook) | Fixture |
| Mapas (`Microsoft.WindowsMaps`) | Listado/removível se presente | **Implementar** (2A/2B) | Win10/11 (descontinuado em 2025) | Appx usuário + Provisionado | Seguro | Nenhuma | `Microsoft.WindowsMaps` | Microsoft Store (quando disponível) | Fixture |
| Notícias (`Microsoft.BingNews`) | Listado/removível se presente | **Implementar** (2A/2B — preset *Apps promocionais*) | Win10/11 | Appx usuário + Provisionado | Seguro | Nenhuma | `Microsoft.BingNews` | Microsoft Store | Já testado em `management.test.ts` |
| Bloco de Notas moderno (`Microsoft.WindowsNotepad`) | Listado/removível se presente | **Implementar** (2A/2B — aviso: substituto padrão do `notepad.exe` no Win11; existe também Capability `App.Support.QuickAssist`/Notepad clássico em builds antigos) | Win11 (Appx) / Win10 (Capability) | Appx usuário + Provisionado / Capability | Moderado | Associação `.txt` | `Microsoft.WindowsNotepad` | Microsoft Store | Fixture Win10 vs Win11 |
| OneNote (`Microsoft.Office.OneNote`) | Listado/removível se presente | **Implementar** (2A/2B — distinguir UWP legado vs Office Win32) | Win10 (UWP) / Win11 (Office Win32) | Appx usuário + Provisionado / Win32 | Moderado (cadernos sincronizados) | Conta Microsoft | `Microsoft.Office.OneNote` | Microsoft Store / Office | Fixture |
| Outlook para Windows (`Microsoft.OutlookForWindows`) | Listado/removível se presente | **Implementar** (2A/2B — distinguir do Outlook clássico Win32) | Win11 23H2/24H2+ | Appx usuário + Provisionado | Baixo | Contas de e-mail | `Microsoft.OutlookForWindows` | Microsoft Store | Fixture |
| Paint (`Microsoft.Paint` / `Microsoft.Windows.MSPaint` Capability) | Listado/removível se presente | **Implementar** (2A/2B — Win11 é Appx; Win10 é Capability `Microsoft.Windows.MSPaint~~~~0.0.1.0`) | Win10 (Capability) / Win11 (Appx) | Appx + Provisionado / Capability | Baixo | Nenhuma | `Microsoft.Paint` | Microsoft Store / DISM Capability | Fixture Win10 vs Win11 |
| Paint 3D (`Microsoft.MSPaint`) | Listado/removível se presente | **Implementar** (2A/2B — descontinuado pela Microsoft) | Win10 (ausente no Win11 limpo) | Appx usuário + Provisionado | Seguro | Nenhuma | `Microsoft.MSPaint` | Descontinuado (sem garantia de Store) | Fixture |
| Pessoas (`Microsoft.People`) | Listado/removível se presente | **Implementar** (2A/2B) | Win10/11 | Appx usuário + Provisionado | Seguro | Integração Mail/Calendar | `Microsoft.People` | Microsoft Store | Fixture |
| Power Automate (`Microsoft.PowerAutomateDesktop`) | Listado/removível se presente | **Implementar** (2A/2B) | Win11 | Appx usuário + Provisionado | Seguro | Fluxos locais se usados | `Microsoft.PowerAutomateDesktop` | Microsoft Store | Fixture |
| Assistência Rápida (`MicrosoftCorporationII.QuickAssist` / Capability `App.Support.QuickAssist`) | Listado se Appx | **Implementar** (2A/2B — Appx no Win11; Capability no Win10) | Win10 (Capability) / Win11 (Appx) | Appx + Provisionado / Capability | Seguro | Suporte remoto | `MicrosoftCorporationII.QuickAssist` | Microsoft Store / Capability | Fixture Win10 vs Win11 |
| Skype (`Microsoft.SkypeApp`) | Listado/removível se presente | **Implementar** (2A/2B — descontinuado) | Win10 / Win11 antigo | Appx usuário + Provisionado | Seguro | Nenhuma | `Microsoft.SkypeApp` | Descontinuado | Fixture |
| Ferramenta de Captura (`Microsoft.ScreenSketch`) | Listado/removível se presente | **Implementar** (2A/2B — aviso: atalho `Win+Shift+S` depende dele) | Win10/11 | Appx usuário + Provisionado | Moderado | Atalho `Win+Shift+S` | `Microsoft.ScreenSketch` | Microsoft Store | Fixture + aviso |
| Gravador de Etapas (`App.StepsRecorder~~~~0.0.1.0`) | Não listado hoje (é Capability) | **Implementar** (2A inventário de Capability; 3B remoção opcional com Admin) | Win10/11 (descontinuado no Win11 24H2) | Capability | Seguro | Admin para remoção | `Get-WindowsCapability` | `Add-WindowsCapability` (se suportado pelo build) | Fixture Capability |
| Notas Autoadesivas (`Microsoft.MicrosoftStickyNotes`) | Listado/removível se presente | **Implementar** (2A/2B — aviso de notas locais) | Win10/11 | Appx usuário + Provisionado | Moderado (dados locais) | Notas locais/conta MS | `Microsoft.MicrosoftStickyNotes` | Microsoft Store | Fixture |
| Teams (`MSTeams` / `MicrosoftTeams`) | Listado/removível se presente | **Implementar** (2A/2B — diferenciar Teams pessoal Win11 `MicrosoftTeams` vs novo `MSTeams` corporativo) | Win11 (22000+) | Appx usuário + Provisionado | Baixo | Reuniões/chat | `MSTeams` / `MicrosoftTeams` | Microsoft Store / instalador oficial | Fixture |
| Dicas (`Microsoft.Getstarted`) | Listado/removível se presente | **Implementar** (2A/2B — preset *Apps promocionais*) | Win10/11 (descontinuado no Win11 24H2) | Appx usuário + Provisionado | Seguro | Nenhuma | `Microsoft.Getstarted` | Microsoft Store (quando disponível) | Fixture |
| To Do (`Microsoft.Todos`) | Listado/removível se presente | **Implementar** (2A/2B) | Win11 | Appx usuário + Provisionado | Seguro | Conta MS | `Microsoft.Todos` | Microsoft Store | Fixture |
| Gravador de Voz / Som (`Microsoft.WindowsSoundRecorder`) | Listado/removível se presente | **Implementar** (2A/2B) | Win10/11 | Appx usuário + Provisionado | Seguro | Nenhuma | `Microsoft.WindowsSoundRecorder` | Microsoft Store | Fixture |
| Carteira (`Microsoft.Wallet`) | Listado/removível se presente | **Implementar** (2A/2B — descontinuado) | Win10 (ausente no Win11) | Appx usuário + Provisionado | Seguro | Nenhuma | `Microsoft.Wallet` | Descontinuado | Fixture |
| Clima (`Microsoft.BingWeather`) | Listado/removível se presente | **Implementar** (2A/2B — preset *Apps promocionais*) | Win10/11 | Appx usuário + Provisionado | Seguro | Nenhuma | `Microsoft.BingWeather` | Microsoft Store | Fixture |
| WordPad (`Microsoft.Windows.WordPad~~~~0.0.1.0`) | Não listado hoje (é Capability) | **Implementar** (2A inventário; 3B remoção — **removido nativamente no Win11 24H2**) | Win10 / Win11 até 23H2 (ausente 24H2+) | Capability | Seguro | Admin para remoção | `Get-WindowsCapability` | `Add-WindowsCapability` (até 23H2) | Fixture ausente 24H2 |
| Vincular ao Celular (`Microsoft.YourPhone`) | Listado/removível se presente | **Implementar** (2A/2B — em alguns builds Win11 pode estar marcado `NonRemovable` ou requerer aviso) | Win10/11 | Appx usuário + Provisionado | Baixo | Integração Android/iOS | `Microsoft.YourPhone` | Microsoft Store | Fixture |

---

### 3.2 Jogos e mídia (8 itens)

| Opção original | Equivalente atual no CoreShift | Tratamento no CoreShift | Windows / Edição / Build | Escopo | Risco | Dependências | Evidência | Método de recuperação | Teste |
|---|---|---|---|---|---|---|---|---|---|
| Game Assist (`Microsoft.Edge.GameAssist`) | Listado se Appx presente | **Implementar** (2A/2B) | Win11 24H2+ | Appx usuário + Provisionado | Seguro | Edge / Game Bar | `Microsoft.Edge.GameAssist` | Microsoft Store | Fixture |
| Solitaire Collection (`Microsoft.MicrosoftSolitaireCollection`) | Listado/removível se presente | **Implementar** (2A/2B — preset *Apps promocionais*) | Win10/11 | Appx usuário + Provisionado | Seguro | Nenhuma | `Microsoft.MicrosoftSolitaireCollection` | Microsoft Store | Fixture |
| Apps Xbox (`Microsoft.GamingApp`, `Microsoft.XboxApp`, `Microsoft.XboxGamingOverlay`, `Microsoft.Xbox.TCUI`, `Microsoft.XboxGameOverlay`, `Microsoft.XboxSpeechToTextOverlay`) | Listados em `AppsManager` | **Implementar** (2A/2B — **atenção**: manter `Microsoft.XboxIdentityProvider` avisado/protegido quando jogos Game Pass/Store dependerem de login Xbox; nunca remover sem aviso de impacto em jogos!) | Win10/11 | Appx usuário + Provisionado | Moderado (quebra login Xbox/Game Pass se remover `XboxIdentityProvider`) | Jogos Microsoft Store / Game Pass | Pacotes `Microsoft.Xbox*` / `Microsoft.GamingApp` | Microsoft Store | Fixture + teste de dependência |
| Filmes e TV (`Microsoft.ZuneVideo`) | Listado/removível se presente | **Implementar** (2A/2B) | Win10/11 | Appx usuário + Provisionado | Seguro | Nenhuma | `Microsoft.ZuneVideo` | Microsoft Store | Fixture |
| Windows Media Player moderno (`Microsoft.ZuneMusic`) | Listado/removível se presente | **Implementar** (2A/2B) | Win10/11 | Appx usuário + Provisionado | Seguro | Nenhuma | `Microsoft.ZuneMusic` | Microsoft Store | Fixture |
| Windows Media Player clássico (`Media.WindowsMediaPlayer~~~~0.0.12.0` / Feature `WindowsMediaPlayer`) | Não listado hoje | **Implementar** (2A inventário; 3B remoção opcional com Admin) | Win10/11 (não-N) | Capability / Optional Feature | Baixo | Admin; alguns apps antigos usam DirectShow/WMP | `Get-WindowsCapability` / `Get-WindowsOptionalFeature` | `Add-WindowsCapability` / `Enable-WindowsOptionalFeature` | Fixture Capability |
| Recursos de mídia (`MediaPlayback` Optional Feature) | Não listado hoje | **Somente inventário** (remover `MediaPlayback` quebra reprodução de mídia/codecs em vários apps) | Win10/11 | Optional Feature | Alto | Codecs/DirectShow | `Get-WindowsOptionalFeature` | `Enable-WindowsOptionalFeature` | Fixture |
| Mixed Reality (`Microsoft.MixedReality.Portal`) | Listado/removível se presente | **Implementar** (2A/2B — descontinuado no Win11 24H2) | Win10 / Win11 até 23H2 | Appx usuário + Provisionado | Seguro | Headsets WMR | `Microsoft.MixedReality.Portal` | Microsoft Store (até 23H2) | Fixture |

---

### 3.3 Produtividade e sincronização (3 itens)

| Opção original | Equivalente atual no CoreShift | Tratamento no CoreShift | Windows / Edição / Build | Escopo | Risco | Dependências | Evidência | Método de recuperação | Teste |
|---|---|---|---|---|---|---|---|---|---|
| Office / Microsoft 365 (`Microsoft.MicrosoftOfficeHub` vs suíte Click-to-Run Win32) | `MicrosoftOfficeHub` listado como Appx; Office Win32 listado como Win32 | **Implementar** (2A/2B apenas para o atalho/hub `Microsoft.MicrosoftOfficeHub` com ação individual; **suíte Office Win32 fica fora do lote Debloat** para preservar licença, arquivos e perfil) | Win10/11 | Appx (`OfficeHub`) vs Win32 (suíte) | Alto (suíte) / Baixo (`OfficeHub`) | Documentos, Outlook, licença M365 | Diferença entre `Microsoft.MicrosoftOfficeHub` e Click-to-Run | Microsoft Store (`OfficeHub`) / portal Microsoft 365 | Fixture diferenciando Hub vs Suíte |
| OneDrive (`OneDriveSetup.exe` / Win32 por usuário ou sistema) | Listado como Win32 em `AppsManager` | **Somente inventário** na 2A/2B; se ofertado na 3B, exigir **ação individual** com aviso explícito de pastas sincronizadas (`Desktop`/`Documents`/`Pictures` via Known Folder Move), nunca em lote | Win10/11 | Win32 (Usuário/Sistema) + Política | Alto (risco de perda percebida de arquivos em nuvem) | Known Folder Move / credenciais | `OneDriveSetup.exe /uninstall` | Instalador oficial Microsoft OneDrive | Fixture + bloqueio em lote |
| OneSync (`OneCoreUAP.OneSync` / serviço `OneSyncSvc`) | Serviço listado em **Serviços** | **Somente inventário** / **Fora do lote Debloat** (dependência de sincronização de Contatos, Email, Calendário e contas do Windows) | Win10/11 | Serviço / Componente do sistema | Alto | Email, Calendário, Pessoas | Serviço `OneSyncSvc` | Restaurar serviço | Fixture proteção |

---

### 3.4 Recursos opcionais, acessibilidade e ferramentas (11 itens)

| Opção original | Equivalente atual no CoreShift | Tratamento no CoreShift | Windows / Edição / Build | Escopo | Risco | Dependências | Evidência | Método de recuperação | Teste |
|---|---|---|---|---|---|---|---|---|---|
| Windows Hello facial (`Hello.Face.*` Capability) | Não listado hoje | **Somente inventário** (preservar recurso de autenticação biométrica em uso; nunca em lote) | Win10/11 | Capability | Alto (autenticação) | Login Windows Hello | `Get-WindowsCapability` | `Add-WindowsCapability` | Fixture |
| Manuscrito / Escrita à tinta (`Language.Handwriting.*` Capability) | Não listado hoje | **Somente inventário** (preservar acessibilidade/caneta/touch) | Win10/11 | Capability | Moderado (acessibilidade/touch) | Caneta / tela sensível | `Get-WindowsCapability` | `Add-WindowsCapability` | Fixture |
| Painel de Entrada Matemática (`MathRecognizer~~~~0.0.1.0`) | Não listado hoje | **Implementar** (2A inventário; 3B remoção opcional individual com Admin) | Win10/11 | Capability | Baixo | Admin | `Get-WindowsCapability` | `Add-WindowsCapability` | Fixture |
| Fala (`Language.Speech.*` / `Language.TextToSpeech.*`) | Não listado hoje | **Somente inventário** (preservar acessibilidade e Narrador) | Win10/11 | Capability | Alto (acessibilidade) | Narrador / reconhecimento de voz | `Get-WindowsCapability` | `Add-WindowsCapability` | Fixture |
| Internet Explorer (`Browser.InternetExplorer~~~~0.0.11.0` / Feature `Internet-Explorer-Optional-amd64`) | Não listado hoje | **Somente inventário** / avaliar na 3B com aviso (o modo IE do Edge e aplicativos legados empresariais usam bibliotecas MSHTML/IE) | Win10 / Win11 (descontinuado como browser, mantido para IE Mode) | Capability / Optional Feature | Moderado | Edge IE Mode / apps legados | `Get-WindowsCapability` | `Add-WindowsCapability` | Fixture |
| OpenSSH Client (`OpenSSH.Client~~~~0.0.1.0`) | Não listado hoje | **Implementar** (2A inventário; 3B remoção opcional individual com Admin — útil para devs, não incluir em presets) | Win10/11 | Capability | Moderado (quebra `ssh`/`git` via SSH) | Admin; Git/SSH | `Get-WindowsCapability` | `Add-WindowsCapability` | Fixture |
| PowerShell 2.0 (`MicrosoftWindowsPowerShellV2Root` / `V2`) | Não listado hoje | **Implementar** (2A inventário; 3B remoção opcional com Admin — descontinuado/legado; removido no Win11 24H2+ em atualizações recentes) | Win10 / Win11 (pode já estar ausente) | Optional Feature | Seguro | Admin | `Get-WindowsOptionalFeature` | `Enable-WindowsOptionalFeature` | Fixture |
| PowerShell ISE (`Microsoft.Windows.PowerShell.ISE~~~~0.0.1.0`) | Não listado hoje | **Implementar** (2A inventário; 3B remoção opcional individual com Admin) | Win10/11 | Capability | Seguro | Admin | `Get-WindowsCapability` | `Add-WindowsCapability` | Fixture |
| Windows Recall (`Recall` Optional Feature) | Não listado hoje | **Implementar** (2A inventário; 3B desativação opcional com Admin e reboot; presente apenas em Copilot+ PCs / Win11 24H2+) | **Win11 24H2+** (Copilot+ PCs / NPU) | Optional Feature + Política | Moderado | Admin + reboot; ausente na maioria dos PCs | `Get-WindowsOptionalFeature -FeatureName Recall` | `Enable-WindowsOptionalFeature` | Fixture presente/ausente |
| Cliente de Área de Trabalho Remota (`mstsc` / `Microsoft.RemoteDesktop` Appx) | Appx listado se presente | **Implementar** (2A/2B apenas para o app Store `Microsoft.RemoteDesktop`; preservar o `mstsc.exe` nativo do Windows) | Win10/11 | Appx vs componente nativo | Baixo (Appx) / Alto (`mstsc`) | Conexões RDP | `Microsoft.RemoteDesktop` | Microsoft Store | Fixture |
| Windows Terminal (`Microsoft.WindowsTerminal`) | **Protegido** em `PROTECTED_APP_PATTERNS` | **Já existe (Protegido)** — manter protegido como console padrão do Win11 | Win10/11 | Appx usuário + Provisionado | Alto no Win11 (console padrão) | Prompt/PowerShell | `src/core/windows-mgmt/apps-manager.ts` | Microsoft Store | Já coberto |

---

### 3.5 Microsoft Store e dependências protegidas

| Opção original | Equivalente atual no CoreShift | Tratamento no CoreShift | Windows / Edição / Build | Escopo | Risco | Dependências | Evidência | Método de recuperação | Teste |
|---|---|---|---|---|---|---|---|---|---|
| Microsoft Store (`Microsoft.WindowsStore`, `Microsoft.StorePurchaseApp`, `Microsoft.Services.Store*`) | **Protegido** em `PROTECTED_APP_PATTERNS` | **Já existe (Protegido)** — nunca removível pelo CoreShift | Win10/11 (ausente em LTSC por padrão) | Appx + Provisionado | Crítico | Atualização e reinstalação de apps | `src/core/windows-mgmt/apps-manager.ts` | N/A (bloqueado) | Já coberto em `apps-metadata-and-icons.test.ts` |
| WinGet / App Installer (`Microsoft.DesktopAppInstaller`) | **Protegido** em `PROTECTED_APP_PATTERNS` | **Já existe (Protegido)** — essencial para *Instalar essenciais* e *Atualizar aplicativos* | Win10/11 | Appx + Provisionado | Crítico | CoreShift Essentials/Updates | `src/core/windows-mgmt/apps-manager.ts` | N/A (bloqueado) | Já coberto |
| Runtimes compartilhados (`Microsoft.VCLibs*`, `Microsoft.UI.Xaml*`, `Microsoft.NET.*`, `Microsoft.WindowsAppRuntime*`, `Microsoft.DirectX*`) | Parcial (`VCLibs`, `UI.Xaml`, `.NET` protegidos; adicionar `WindowsAppRuntime` e `WebExperience` na 2A) | **Implementar** (expandir `PROTECTED_APP_PATTERNS` na 2A para incluir `Microsoft.WindowsAppRuntime*`, `Microsoft.Winget.Source*` e componentes de shell/busca essenciais por build) | Win10/11 | Framework Appx | Crítico | Todos os apps WinUI/Store | `apps-manager.ts` | N/A (bloqueado) | Unitário 2A |
| Segurança, Shell, Busca, Contas e Drivers (`SecHealthUI`, `ShellExperienceHost`, `StartMenuExperienceHost`, `AAD.BrokerPlugin`, `AccountsControl`, `Windows.CBSPreview`, `MicrosoftWindows.Client.*`, `NVIDIACorp.*`, `AdvancedMicroDevicesInc*`, `AppUp.IntelGraphics*`) | **Protegido** em `PROTECTED_APP_PATTERNS` + flag `NonRemovable` | **Já existe (Protegido)** — revisar e complementar com `Microsoft.Windows.Search` / `MicrosoftWindows.Client.CBS` na 2A | Win10/11 | Sistema / Appx | Crítico | Shell, login, segurança e drivers | `apps-manager.ts` | N/A (bloqueado) | Já coberto + expandir na 2A |

---

## 4. Lacunas Arquiteturais Identificadas para as Próximas Etapas

1. **Etapa 2A (Inventário ampliado — somente leitura) — ✅ Concluída**:
   - Implementados `scripts/powershell/debloat-inventory.ps1`, `src/core/windows-mgmt/debloat-catalog.ts`, `AppsManager.getDebloatInventory()`, canal IPC `debloat:inventory`, visão `DebloatInventoryView.tsx` e suíte `tests/debloat-inventory.test.ts` (6 testes).
   - `PROTECTED_APP_PATTERNS` expandido com `Microsoft.WindowsAppRuntime*`, `Microsoft.Winget.Source*`, `Microsoft.Windows.Search*`, `Microsoft.DirectX*` e `OneCoreUAP.OneSync`, e dependência explícita registrada para `Microsoft.XboxIdentityProvider`, OneDrive e Office Win32.
2. **Etapa 2B (Remoção seletiva do usuário atual) — ✅ Concluída**:
   - Fluxo implementado com seleção inicial desmarcada, preset revisável **Apps promocionais**, prévia por item com identificador exato (`name` + `PackageFullName`), dependências e método oficial de reinstalação, fila sequencial com revalidação de proteção, isolamento de falhas, parada após o item atual, histórico de operações e 4 testes em `tests/debloat-batch.test.ts`.
3. **Etapa 3A (Preferências reversíveis do Explorador e Barra de Tarefas) — ✅ Concluída**:
   - Motor de Registro estendido com suporte a `(Default)` (`/ve`) e `deleteKeyOnRevert` (`registry-reader.ts`, `registry-writer.ts`, `engine.ts`).
   - 17 preferências reversíveis HKCU adicionadas em `src/optimizations/catalog.ts` com validação por OS/build, snapshot SHA-256 e reversão exata, mais ação explícita opcional `tools:restart-explorer` e 4 testes em `tests/explorer-taskbar-prefs.test.ts`.
4. **Etapa 3B (Recursos avançados) — ✅ Concluída**:
   - Adicionadas 11 preferências reversíveis de Personalização e Ajustes de Sistema em `src/optimizations/catalog.ts` (com bloqueio `REQUIRES_ADMIN` em HKLM e `chassis: ['desktop']` no Num Lock).
   - Implementada remoção elevada individual via `dism.exe` sem shell (`debloat:remove-elevated`) com allowlists fechadas para provisionados não protegidos, Optional Features (`PowerShell 2.0`, `Recall`) e Capabilities seguras (`StepsRecorder`, `WordPad`, `MathRecognizer`, `PowerShell ISE`, `WMP clássico`), preservando autenticação, acessibilidade, Store, WinGet e runtimes, mais 3 testes em `tests/debloat-advanced-3b.test.ts`.
   - Itens pendentes para futura expansão opcional: suporte a edição bit-a-bit `REG_BINARY` (`UserPreferencesMask`), papel de parede/tela de bloqueio local e limpeza assistida de `Windows.old`.
5. **Etapa 4 (Validação integrada) — ✅ Concluída**:
   - Validado em fixtures automatizadas (`tests/debloat-inventory.test.ts`, `tests/debloat-batch.test.ts`, `tests/explorer-taskbar-prefs.test.ts`, `tests/debloat-advanced-3b.test.ts`, `tests/debloat-e2e-validation.test.ts`) cobrindo Windows 10 (19045), Windows 11 (22000/26100) e LTSC (`EnterpriseS` 19044), tradução `(Default)`/`(Padrão)`, múltiplos escopos, ausência/descontinuados, bloqueio de Store/WinGet pós-lote, falha parcial, parada após o item atual, idempotência (`ALREADY_APPLIED`), integridade SHA-256 de snapshots e reversão completa (**151 testes em 30 suítes**, `typecheck`, `build` e `verify:release` verdes).
   - **Nota sobre ambiente**: conforme `AGENTS.md`, nenhuma alteração real foi executada no computador de desenvolvimento e não há VMs descartáveis Windows 10/11/LTSC provisionadas neste ambiente; recomenda-se executar uma rodada de fumaça em VM descartável antes de publicar a próxima tag de release.
