# Changelog — CoreShift

Todas as alterações notáveis deste projeto serão documentadas neste arquivo.
O formato segue [Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/) e [Versionamento Semântico](https://semver.org/lang/pt-BR/).

## [3.0.4] - 2026-12-27

### Segurança
- **Etapa 2 — Privacidade das exportações** (`src/core/diagnostics/support-bundle.ts`, `src/core/deep-clean/{session-scan-runner,storage-analyzer}.ts`, `src/core/drivers-center/scan-log.ts`, `tests/privacy-unicode-and-ipv6-etapa2-v304.test.ts`):
  - O pacote de suporte não ocultava nomes de usuário e de computador que começam ou terminam com acento (`José`) ou usam outro alfabeto (`山田`) fora de `C:\Users`. Agora oculta, sem atingir pedaços de outras palavras.
  - Endereços IPv6 abreviados, como `fe80::1`, também são ocultados, inclusive com zona ou IPv4 embutido.
  - A exportação da prévia da Limpeza Profunda usa a mesma ocultação, também no caminho relativo. A da análise de armazenamento passa a ocultar o nome do arquivo, que antes saía sem tratamento.
  - No log de drivers, o sobrenome depois de um espaço (`C:\Users\Maria Silva`) não fica mais visível.

### Corrigido
- **Etapa 3 — Diagnóstico, alertas e benchmarks** (`src/core/diagnostics/{updates-drivers,inventory,alerts-engine,battery-sleep}.ts`, `src/core/benchmarks/benchmark-service.ts`, `src/renderer/{pages/{BenchmarksPage,PowerPage,UpdatesDriversTab},components/BatteryStatusPanel}.tsx`, `src/renderer/lib/benchmark-format.ts`, `tests/diagnostics-and-benchmarks-etapa3-v304.test.ts`):
  - Comparar capturas não mostra mais remoções falsas quando uma delas não conseguiu ler os drivers. Nesse caso, só as placas de vídeo presentes nas duas são comparadas, e a tela explica o motivo.
  - Um alerta só avisa a recuperação quando o disparo foi avisado. Antes, com o valor oscilando, chegavam vários avisos de "Recuperado".
  - Uma falha ao consultar a bateria aparece como falha, com opção de tentar de novo, e não como computador sem bateria.
  - O benchmark multi-thread não mostra mais um valor inventado quando os processos paralelos falham, nem fica travado se um deles encerrar. Ele passa a medir só o tempo de trabalho e não é comparado em porcentagem com resultados de versões anteriores.
  - A leitura de disco do benchmark é identificada como leitura com cache do Windows, pois não representa a velocidade do disco. O destaque passa a ser a escrita.
- **Etapa 1 — Drivers e instaladores** (`src/core/drivers-center/drivers-center-service.ts`, `src/core/gpu-drivers/gpu-drivers-service.ts`, `src/core/security/elevation-error.ts`, `src/shared/{types/drivers-center,schemas/ipc}.ts`, `src/renderer/{pages/DriversPage,components/drivers/DriversQueuePanel}.tsx`, `tests/drivers-restore-point-and-elevation-etapa1-v304.test.ts`):
  - Se o ponto de restauração pedido não puder ser criado, nada é baixado nem instalado. A tela mostra o motivo e pergunta se você quer continuar sem ele. Antes, a instalação seguia mesmo assim.
  - *Parar após o item atual* também vale antes do primeiro item. Antes, o primeiro driver era instalado.
  - Um instalador que exige administrador mostra uma orientação clara em vez de um erro técnico com a pasta do usuário. A revisão avisa antes quando o CoreShift não está aberto como administrador.
  - Um driver já instalado não aparece mais como falha quando o Windows não responde à consulta final ou decide manter o driver atual (código 259).
  - A atualização de um driver de vídeo pendente de reinicialização só é confirmada quando o driver muda, e não porque o aplicativo do fabricante já estava instalado.

## [3.0.3] - 2026-12-27

### Segurança
- **Etapa 4 — Pasta temporária dos instaladores** (`src/core/security/{verified-staging,powershell}.ts`, `scripts/powershell/current-user-sid.ps1`, `tests/staging-acl-and-active-ops-etapa4-v303.test.ts`):
  - A pasta onde os drivers baixados são verificados não recebia a restrição de acesso quando o nome de usuário tinha acento ou outro alfabeto. O usuário agora é identificado pelo SID.
  - Se o Windows recusar a restrição, isso fica registrado no log. A conferência do SHA-256 antes de executar continua obrigatória.

### Corrigido
- **Etapa 4 — Aviso ao fechar e testes estáveis** (`src/main/windows/active-operations.ts`, `src/main/{main,ipc/register}.ts`, `tests/fixtures/simulated-volume.ts`):
  - Fechar o app durante a limpeza de arquivos temporários ou durante a aplicação ou reversão de otimizações agora mostra o aviso de operação em andamento, uma única vez.
  - Três arquivos de teste consultavam o disco real e podiam falhar com o PC ocupado. Agora usam uma consulta simulada, e um teste impede que isso volte.
- **Etapa 3 — Ping, quarentena e atualização de aplicativos** (`src/core/network/network-service.ts`, `src/core/deep-clean/{quarantine-manager,session-controller}.ts`, `src/core/windows-mgmt/apps-updater.ts`, `src/renderer/{components/DeepCleanPreviewTab.tsx,lib/quarantine-messages.ts}`, `tests/ping-quarantine-winget-etapa3-v303.test.ts`):
  - O teste de ping mostrava 100% de perda em destinos IPv6. As respostas agora são reconhecidas em IPv4 e IPv6, em qualquer idioma, sem contar a linha de resumo.
  - Um arquivo em uso não impede mais esvaziar a quarentena: os demais itens são removidos, cada um é tentado uma única vez e a tela informa quantos falharam e por quê. Os que falharam continuam disponíveis.
  - Restaurar um item da quarentena é recusado quando não dá para verificar se já existe um arquivo no destino. Antes, isso era tratado como destino livre.
  - Um aplicativo só é atualizado quando uma nova consulta ao WinGet confirma pacote, versão, fonte e que ele não está fixado. Antes, se a consulta falhasse ou a oferta sumisse, a atualização seguia mesmo assim.
- **Etapa 2 — Perfis de jogos e leitura do Registro** (`src/core/gaming/gaming-service.ts`, `src/core/optimization-engine/{registry-reader,registry-writer}.ts`, `src/core/storage/original-value.ts`, `scripts/powershell/{games-detect,registry-probe}.ps1`, `src/renderer/{pages/GamingPage,components/GamesDetectionNotice}.tsx`, `src/renderer/lib/gaming-messages.ts`, `tests/game-profiles-and-registry-etapa2-v303.test.ts`):
  - Trocar ou apagar o `.exe` de um perfil restaura primeiro a preferência de GPU do executável antigo. Antes, o antigo ficava alterado e o valor original se perdia.
  - Remover um perfil restaura a preferência antes de apagá-lo. Se a restauração falhar, o perfil e o original são mantidos e a tela mostra o motivo.
  - Se uma etapa falhar no meio, o app repõe os valores anteriores do Registro e informa se conseguiu.
  - Dois perfis com o mesmo `.exe` não desfazem mais a preferência um do outro, e um valor gravado pelo próprio app não é guardado como original.
  - Quando o `reg.exe` responde sem erro, mas com texto não reconhecido (ex.: pasta em japonês exibida como `??`), o app faz uma segunda consulta em vez de concluir que o valor não existe. Vale também para as otimizações.
  - Uma falha na detecção não aparece mais como "nenhum jogo": a tela informa o que falhou, oferece *Reescanear* e mantém os perfis salvos visíveis.
- **Etapa 1 — Serviços e plano de energia só mudam com o original salvo** (`src/core/storage/{original-value,database}.ts`, `src/core/services/service-manager.ts`, `src/core/gaming/gaming-service.ts`, `src/shared/lib/error-translator.ts`, `src/renderer/{pages/GamingPage.tsx,lib/gaming-messages.ts}`, `tests/original-before-change-etapa1-v303.test.ts`):
  - Mudar o modo de um serviço ou o plano de energia segue sempre a ordem ler, salvar, confirmar e só então alterar. Se o valor atual não puder ser lido ou salvo, nada é alterado e a tela explica o motivo. Antes, a mudança ocorria e não havia como desfazê-la.
  - Uma falha ao ler o banco não é mais tratada como "nada salvo", o que podia sobrescrever o original já guardado.
  - Restaurar o modo do serviço ou o plano de energia só apaga o original depois que o Windows confirma a restauração.
  - "Parar" confirma que o serviço parou; se o prazo acabar, a tela informa que a parada não foi confirmada.
  - O plano de energia ativo vem de uma consulta própria, sem depender da detecção de jogos. A mensagem sobre restaurar o plano anterior só aparece quando ele foi salvo.
  - O modo do serviço é lido só no campo correto: palavras como `DISABLED` no caminho do executável não confundem mais a leitura.

## [3.0.2] - 2026-12-27

### Segurança
- **Etapa 4 — Consulta reserva do Registro sem código montado com texto** (`scripts/powershell/registry-probe.ps1`, `src/core/security/powershell.ts`, `src/core/optimization-engine/{registry-reader,registry-writer}.ts`, `src/core/windows-mgmt/debloat-restore-service.ts`, `tests/registry-probe-and-params-etapa4-v302.test.ts`):
  - Em Windows com idioma não reconhecido, um caminho de jogo com aspa curva (`’`) podia executar um comando no PowerShell. A consulta agora usa um script fixo e registrado, e raiz, chave e nome vão como dados. A resposta só vale com código 0 e formato exato.
  - A restauração de aplicativos a partir do manifesto local também passa o caminho como dado, nunca dentro do comando.

### Corrigido
- **Etapa 4 — Registro, caminhos com acento e teste instável** (mesmos arquivos e `tests/deep-clean-safety-and-scale-etapa2-v300.test.ts`):
  - Excluir um valor ou chave do Registro só é dado como concluído quando a ausência é confirmada; uma falha desconhecida vira erro e permite nova tentativa.
  - Parâmetros com acentos chegavam corrompidos aos scripts PowerShell. A verificação de assinatura, por exemplo, não encontrava arquivos em pastas como `Usuário José`.
  - O teste do limite de eventos da Limpeza Profunda compara os eventos com a duração real, em vez de um número fixo que falhava com o PC ocupado.
  - Os três testes que medem telas no Edge têm prazo maior, pois estouravam o tempo com o PC ocupado. As verificações não mudaram.
- **Etapa 3 — Trava nas remoções individuais e proteção do antivírus** (`src/core/windows-mgmt/apps-manager.ts`, `src/core/services/service-manager.ts`, `scripts/powershell/services-list.ps1`, `src/main/{main,windows/active-operations}.ts`, `src/shared/lib/error-translator.ts`, `src/renderer/{pages/AppsPage,components/DebloatInventoryView}.tsx`, `tests/individual-lock-and-av-etapa3-v302.test.ts`):
  - Remover um aplicativo ou recurso individualmente ignorava `globalWindowsOpLock` e podia rodar junto com a Manutenção. Agora a trava é reservada antes do snapshot; se estiver ocupada, nada é removido nem gravado e a tela diz qual operação está em andamento. O lote usa a mesma remoção interna e não bloqueia a si mesmo.
  - Remoções individuais, verificações de Ferramentas e a limpeza de componentes (DISM) passam a gerar o aviso ao fechar o app.
  - Parar, reiniciar ou mudar o modo de um serviço exige que ele esteja na lista atual e que a leitura do antivírus tenha funcionado. Antes, uma lista vazia liberava a ação, e o script escondia a falha como "nenhum antivírus". Em Windows sem `SecurityCenter2`, a recusa explica o motivo.
  - Falha ao ler os serviços aparece como erro, e não como lista vazia.
- **Etapa 2 — Resultado verdadeiro nas verificações de Ferramentas** (`src/core/security/windows-exit-codes.ts`, `src/core/tools/tools-service.ts`, `src/shared/types/v050.ts`, `src/renderer/components/IntegrityCheckResultCard.tsx`, `src/renderer/pages/ToolsPage.tsx`, `tests/integrity-results-etapa2-v302.test.ts`):
  - A tela mostrava "sem erros críticos" sempre que o DISM ou o SFC encerrava com código 0, mesmo quando o texto informava corrupção. Agora texto e código são interpretados juntos, em português e em inglês.
  - Resultados separados, com rótulo, cor e ícone próprios: saudável, problema encontrado, problema grave, reinicialização pendente, exige Administrador, falhou e inconclusivo. Código 0 com texto vazio ou desconhecido é inconclusivo, nunca saudável.
  - Quando há reparo possível, a tela recomenda e abre a aba *Manutenção do sistema*, sem iniciar nada. A saída detalhada preserva o final, onde está a conclusão.
- **Etapa 1 — Exclusões com curinga no Winapp2 e aviso único ao fechar** (`src/core/deep-clean/winapp2-parser.ts`, `src/main/windows/{exit-flow,close-guard,main-window}.ts`, `src/main/main.ts`, `tests/winapp2-wildcards-and-exit-flow-etapa1-v302.test.ts`):
  - `ExcludeKey` com `*` ou `?` no caminho (ex.: `PATH|%LocalAppData%\App\Prof*|*.db`) era aceito sem efeito, e o arquivo protegido virava candidato à limpeza. A comparação agora é feita pasta a pasta, acima, igual e abaixo da raiz; o curinga vale para um único nível e `App\*` não alcança `App2`.
  - Curingas nas pastas do padrão (`Prof*\*.db`) também são respeitados. Exclusões relativas ou com `**` rejeitam a seção, com o motivo na tela.
  - Fechar com uma operação ativa perguntava duas vezes, porque a janela principal não usava a confirmação única da 3.0.1. As janelas inicial e recriada agora são criadas pela mesma função e compartilham o `ExitFlow` com a bandeja e o `before-quit`.
  - A confirmação de saída expira em 30 segundos e é descartada ao reabrir a janela.

## [3.0.1] - 2026-12-26

> **Correção crítica sobre a v3.0.0:** na versão `3.0.0`, as **Otimizações não aplicavam e a restauração reportava falha em Windows em português (pt-BR)** porque o leitor de Registro (`registry-reader.ts`) procurava *"não foi possível localizar"* enquanto o `reg.exe` real responde *"O sistema não pôde localizar a chave do Registro ou valor especificado"*.

### Corrigido
- **Etapa 5 — Serviços em PT-BR/EN-US, proteção de antivírus no processo principal, ações na tela e prova final** (`src/core/services/service-manager.ts`, `src/shared/{constants/ipc-channels,schemas/ipc}.ts`, `src/main/ipc/register.ts`, `src/preload/index.ts`, `src/renderer/pages/ServicesPage.tsx`, `tests/fixtures/windows-cli-outputs.ts`, `tests/services-i18n-and-protection-etapa5-v301.test.ts`, `tests/deep-clean-final-validation.test.ts`, `docs/TEST-MATRIX.md`):
  - `parseScState` agora lê o estado do serviço pelo código numérico e constante Win32 (`1  STOPPED`, `4  RUNNING`), funcionando em Windows pt-BR (`ESTADO`), en-US (`STATE`) e outros idiomas; se a confirmação de parada falhar no `restart`, consulta novamente, tenta religar o serviço e informa claramente o estado final.
  - Proteção de antivírus de terceiros (`SecurityCenter2`) agora é revalidada no processo principal (`ServiceManager.control`) com os metadados reais do serviço, recusando parar/desativar em modo fail-closed caso não seja possível confirmar.
  - Modo de inicialização original é preservado apenas na 1ª mudança (duas alterações seguidas não sobrescrevem o original) e limpo após restaurar; adicionado canal `services:restore-mode` e controles na tela de *Serviços* (*Reiniciar*, seletor de modo e *Restaurar modo original* com confirmação).
  - Criado arquivo central `tests/fixtures/windows-cli-outputs.ts` com saídas reais PT-BR/EN-US (`reg`, `sc`, `sfc`, `dism`, `chkdsk`, `pnputil`, `winget`, `powercfg`), separada a prova funcional do Deep Clean do limite rígido de tempo sob carga paralela, e atualizada a matriz `docs/TEST-MATRIX.md` para **173 canais IPC**.
- **Etapa 4 — Trava única em todas as operações do Windows e aviso único ao fechar** (`src/core/tools/{maintenance-service,tools-service}.ts`, `src/core/drivers-center/drivers-center-service.ts`, `src/core/gpu-drivers/gpu-drivers-service.ts`, `src/core/windows-mgmt/{essentials-installer,apps-updater,apps-manager,debloat-restore-service}.ts`, `src/main/windows/{close-guard,main-window}.ts`, `src/main/main.ts`, `tests/global-lock-and-close-guard-etapa4-v301.test.ts`):
  - `globalWindowsOpLock` agora é adquirida de forma síncrona (antes de qualquer `await`) e liberada em `finally` em todas as operações exclusivas do Windows: Manutenção, Ferramentas (SFC/DISM), Drivers, Drivers de vídeo, Essenciais, Atualizar aplicativos, Debloat em lote e Restauração do Debloat — informando qual operação está ativa e evitando deadlocks com a trava do WinGet.
  - Criado `CloseConfirmationCoordinator` em `close-guard.ts` e integrado em `main-window.ts` (`close`), bandeja (`onQuit`) e `app.on('before-quit')`, garantindo exatamente **uma** confirmação por tentativa de saída (e voltando a perguntar na tentativa seguinte se o usuário cancelar).
- **Etapa 3 — Exclusões do catálogo Winapp2 acima da raiz** (`src/core/deep-clean/winapp2-parser.ts`, `tests/winapp2-exclusions-etapa3-v301.test.ts`):
  - `parseWinapp2Subset` agora normaliza canonicamente (`path.resolve`) raízes e `ExcludeKey` (tratando barra final, maiúsculas/minúsculas e variáveis diferentes apontando para a mesma pasta) com separador estrito de diretório (`App` nunca alcança `App2`).
  - `ExcludeKey=PATH` definido em pasta **acima** da raiz do `FileKey` agora é aplicado à regra e às subpastas (sem padrão protege a raiz inteira gerando 0 candidatos); diferenciação documentada entre `PATH` (recursivo) e `FILE` (direto/caminho explícito), mantendo rejeição da seção para exclusões não interpretáveis.
- **Etapa 2 — Códigos oficiais do WinGet e mensagens reais do SFC** (`src/core/security/windows-exit-codes.ts`, `src/core/windows-mgmt/{apps-updater,essentials-installer,debloat-restore-service}.ts`, `tests/winget-sfc-codes-etapa2-v301.test.ts`):
  - Corrigidos todos os códigos HRESULT do WinGet conforme `returnCodes.md` oficial: `0x8A150109` (instalado, reinicie para concluir), `0x8A15010A` (falha por reinicialização pendente — nunca sucesso), `0x8A15010B` (reinicialização iniciada), `0x8A15010C` (cancelado pelo usuário), `0x8A15010D` (outra versão já instalada), `0x8A15010E` (versão mais recente já instalada — não mais tratado como reboot), `0x8A150010` (nenhum instalador aplicável), `0x8A150041`/`0x8A150046` (termos de pacote/fonte não aceitos), aplicados de forma unificada em *Atualizar aplicativos*, *Instalar essenciais* e *Restauração do Debloat*.
  - `interpretSfcResult` agora normaliza saídas UTF-16LE quebradas em blocos (bytes NUL), reconhece *"Você precisa ser um administrador..."* em pt-BR, repara pendente (`reboot-required`), outro serviço em execução, falha ao iniciar serviço de reparo, metadados corrompidos (falha recomendando DISM) e trata código `0` sem texto como `inconclusive` (nunca `success`).
- **Etapa 1 — Otimizações e restauração no Windows em português** (`src/core/optimization-engine/{registry-reader,registry-writer}.ts`, `src/core/gaming/gaming-service.ts`, `tests/registry-ptbr-etapa1-v301.test.ts`):
  - `classifyRegQueryFailure` agora reconhece a mensagem real do `reg.exe` em português (*"não pôde localizar"* e *"não foi possível localizar"*) com acentos corretos, sem acento e com decodificação OEM corrompida, além do inglês, mantendo o bloqueio estrito para *Acesso negado* (PT-BR e EN-US).
  - Adicionada segunda consulta somente leitura independente do idioma via `.NET Microsoft.Win32.Registry` quando `reg query` retorna código `1` com mensagem não reconhecida (outros idiomas do Windows), separando *não existe*, *acesso negado* e *falha/dúvida* (mantendo o bloqueio em caso de dúvida).
  - Garantida a nova tentativa bem-sucedida de reversão para itens cuja reversão falhou na `3.0.0` (valor já removido), sem falso `'read-error'` em *Comparar atual* (`BackupService.compareWithCurrent`), e validação de erro real de leitura em `GamingService.saveGameProfile` e `WindowsRegistryWriter.deleteValue`/`deleteKey`.

## [3.0.0] - 2026-12-24

### Segurança e Confiabilidade
- **Etapa 8 — Prova final, matriz completa de canais IPC e migração v2.1.3 → v3.0.0** (`docs/TEST-MATRIX.md`, `docs/PROJECT-STATUS.md`, `tests/final-proof-etapa8-v300.test.ts`):
  - Criada a matriz completa [docs/TEST-MATRIX.md](docs/TEST-MATRIX.md) cobrindo **100% dos 172 canais IPC** (157 `invoke` + 15 `event`) com função, tela, risco, cobertura de testes, casos de falha e escopo exclusivo de VM.
  - Adicionado teste automatizado que falha caso qualquer canal IPC fique fora da matriz e teste completo de migração de banco SQLite v2.1.3 (schema v12) + `settings.json` para v3.0.0 (schema v13), comprovando preservação de snapshots, perfis, histórico e restauração íntegra da Quarentena.
  - Documentado em `docs/PROJECT-STATUS.md` tudo o que permanece pendente de validação em VM Windows real.
- **Etapa 7 — Histórico resiliente, mensagens claras e privacidade unificada** (`src/shared/lib/error-translator.ts`, `src/core/diagnostics/support-bundle.ts`, `src/core/deep-clean/storage-analyzer.ts`, `src/core/tools/maintenance-service.ts`, `src/main/{tray,ipc/register}.ts`, `src/preload/index.ts`, `src/shared/constants/ipc-channels.ts`, `src/renderer/{pages/HistoryPage,pages/ServicesPage,pages/ToolsPage,components/SystemMaintenanceTab,components/history/HistoryOperationsLogsPanels}.tsx`, `tests/history-messages-privacy-etapa7-v300.test.ts`, `tests/history-resilience-etapa7-v300.test.tsx`):
  - **Histórico resiliente e sem ruído de detecções**: `HistoryPage` passou a carregar todas as 6 fontes com `Promise.allSettled`, exibindo erro apenas na seção afetada; `HistoryOperationsLogsPanels` oculta execuções `detect` por padrão (com botão *"Mostrar detecções (N)"*) para não empurrar alterações reais para fora da lista.
  - **Aviso de "Resultado desconhecido" persistente**: adicionados `maintenance:unknown-count` e `maintenance:acknowledge-unknown` salvando a ciência do usuário em `app_kv_state`, mantendo o registro intacto no Histórico sem reexibir o banner ao reabrir a aba.
  - **Tradutor único de erros e textos claros**: criado `translateAppError` (causa + próximo passo sem expor caminhos pessoais, aplicado em *Ferramentas* e *Serviços*); removida a menção "(Simulação)" da bandeja (`tray.ts`) e traduzidas todas as ações de confirmação de *Serviços* (`set-disabled` → *"Desativar serviço"*, etc.).
  - **Privacidade unificada**: `redactText` agora trata caminhos pessoais com barra simples (`\`) e barra dupla escapada em JSON (`\\`) de qualquer usuário, e `StorageAnalyzer.formatSanitizedExport` aplica a mesma redação tanto em `path` quanto em `relativePath`.
- **Etapa 6 — Jogos, serviços, inicialização, duplicados e Debloat** (`src/core/optimization-engine/{registry-reader,registry-writer}.ts`, `src/core/gaming/gaming-service.ts`, `src/core/services/service-manager.ts`, `src/core/processes/process-manager.ts`, `src/core/windows-mgmt/{startup-manager,debloat-restore-service}.ts`, `src/core/duplicates/{duplicates-service,duplicates-removal-service}.ts`, `src/core/storage/{migrations,database}.ts`, `src/core/security/exec.ts`, `src/shared/{types/management,types/duplicates,schemas/ipc}.ts`, `src/main/{main,ipc/register}.ts`, `scripts/powershell/{services-list,processes-list,startup-list}.ps1`, `tests/etapa6-gaming-services-startup-duplicates-debloat-v300.test.ts`):
  - **Jogos e Registro**: unificada a validação de chaves/valores em `isValidRegistryKey`/`isValidRegistryValueName` (aceitando `'`, `&` e acentos em caminhos válidos do Windows sem `shell: true`); `mergeGpuPreferenceValue` preserva opções existentes do Windows em `UserGpuPreferences`; preferência anterior de GPU é salva em SQLite v13 (`app_kv_state`) e restaurada ao remover o perfil; plano de energia anterior também é persistido em SQLite.
  - **Serviços**: adicionados `gpsvc`, `KeyIso`, `VaultSvc`, `BDESVC` e `EFS` à lista de proteção, além de detecção automática de antivírus de terceiros via `root/SecurityCenter2`; `restart` agora aguarda confirmação de `STOPPED` com prazo antes de iniciar e confirma `RUNNING` ao final; modo de inicialização anterior (inclusive `AutoDelayed`) é salvo no histórico com `restorePreviousStartMode`.
  - **Processos**: revalidação imediata de nome, caminho e horário de início (`startTimeIso`) do PID antes de executar `taskkill`, impedindo encerrar processo diferente em caso de reuso de PID.
  - **Inicialização**: `startup-list.ps1` agora lê `WOW6432Node` (`StartupApproved\Run32`), pasta Startup do usuário e pasta Startup comum com o estado real em `StartupApproved\StartupFolder`; `StartupManager` aceita nomes válidos com acentos.
  - **Duplicados e Debloat**: `pruneRemovedFilesFromSession` recalcula subgrupos, `reclaimableBytes` e `totalReclaimableBytes`; histórico de Duplicados reconcilia estado diretamente com o banco da Quarentena; pastas sobrepostas são deduplicadas por caminho canônico mesmo quando `ino === 0n` e a remoção recusa usar o próprio arquivo como cópia mantida; arquivos OneDrive somente-na-nuvem são pulados sem download e contabilizados em `skippedCloudOnly`; `createInventoryPresenceChecker` valida `appx-provisioned` separadamente de `appx-user`.
- **Etapa 5 — Monitor sem amostradores duplicados, alertas com dados frescos e otimização de Rede/Proteções** (`src/core/system-monitor/monitor.ts`, `src/core/hardware/collector.ts`, `src/core/diagnostics/alerts-engine.ts`, `src/core/network/network-service.ts`, `src/shared/types/v050.ts`, `src/main/ipc/register.ts`, `scripts/powershell/{network-info,protections-check}.ps1`, `tests/monitor-alerts-and-fresh-data-etapa5-v300.test.ts`):
  - **Monitor**: paradas intencionais (`configure`, `setVisibilityMode`, `stop`) não disparam mais reinício automático; garantido no máximo 1 amostrador ativo, timers pendentes cancelados ao parar e contador de tentativas recuperado após 60 s estáveis.
  - **Inventário e alertas**: fallback de emergência não é mais guardado em cache (recupera na próxima chamada); adicionada consulta leve `getVolumesFreeSpace` via `fs.statfs` (TTL 15 s) usada pelo alerta de pouco espaço em disco; invalidação do plano de energia após troca em Gaming; falhas na consulta de Confiabilidade agora marcam `sensor-unavailable` em vez de `0`.
  - **Rede e Proteções**: `network-info.ps1` migrado para consulta direta `.NET NetworkInterface::GetAllNetworkInterfaces()` (eliminando chamadas lentas por adaptador) e `protections-check.ps1` migrado para CIM direto `MSFT_NetFirewallProfile` com fallback via Registro; `NetworkService` agora sinaliza `isPartial: true` com motivo claro quando recorre ao fallback sem gateway/DNS.
- **Etapa 4 — Fechar, reabrir, operações ativas e cópia para a área de transferência** (`src/main/windows/{window-lifecycle,active-operations,close-guard,main-window}.ts`, `src/main/main.ts`, `src/shared/{constants/ipc-channels,schemas/ipc}.ts`, `src/main/ipc/register.ts`, `src/preload/index.ts`, `src/renderer/lib/clipboard.ts`, `src/renderer/components/{history/SnapshotValuePrimitives,AppListItemCard,SystemMaintenanceTab}.tsx`, `src/renderer/pages/{DiagnosticsPage,HistoryPage,SupportBundleTab}.tsx`, `tests/window-lifecycle-and-clipboard-etapa4-v300.test.ts`):
  - **Ciclo de vida da janela**: com *"Minimizar para a bandeja ao fechar"* desligado, fechar pelo `X` encerra o aplicativo (`shouldQuitOnAllWindowsClosed`); ao abrir pela bandeja ou por segunda instância quando a janela foi destruída, ela é recriada, exibida e focada (`ensureMainWindowVisible`).
  - **Registro central de operações ativas**: `ActiveOperationsRegistry` monitora as 9 operações de longa duração (Manutenção, Drivers, Driver de vídeo, Essenciais, Atualizações, Debloat, Restauração do Debloat, Limpeza profunda/Quarentena e Duplicados) e aciona `confirmCloseDuringActiveOperations` no `X`, em *Sair* da bandeja e no desligamento do Windows (`powerMonitor`), citando a operação ativa e recomendando aguardar.
  - **Copiar texto funcionando com política restritiva**: criado o canal IPC somente-escrita `clipboard:write-text` (validado com Zod, limite de 1 MiB, sem liberar leitura nem relaxar permissões em `hardenSession`) e unificados todos os 7 usos no renderer em `copyTextToClipboard` com feedback explícito de sucesso/falha.
- **Etapa 3 — Comandos longos sem corte em 2 min, downloads seguros, filas protegidas e códigos oficiais** (`src/core/security/{exec,windows-op-lock,safe-download,windows-exit-codes}.ts`, `src/core/deep-clean/windows-official-actions.ts`, `src/core/tools/{tools-service,maintenance-service}.ts`, `src/core/windows-mgmt/{apps-manager,debloat-restore-service,essentials-installer,apps-updater,winget-adapter}.ts`, `src/core/drivers-center/drivers-center-service.ts`, `src/core/gpu-drivers/gpu-drivers-service.ts`, `tests/long-exec-downloads-and-queues-etapa3-v300.test.ts`):
  - `runBinary` deixou de reduzir silenciosamente prazos acima de 120 s (agora lança `TIMEOUT_EXCEEDS_MAX`), e `runLongBinary` foi expandido para `pnputil` e adotado em limpeza de componentes (`DISM`), verificação de integridade (`ToolsService`), remoção/restauração do Debloat e instalação de driver via `PnPUtil`, com trava única `WindowsOperationLock`.
  - Filas de Drivers (`runQueueLoop`), Essenciais (`EssentialsInstallerService`) e Atualizar aplicativos (`AppsUpdaterService`) agora rodam sob `try/catch/finally` completo: falhas de ponto de restauração ou exceções inesperadas do adaptador liberam a fila, marcam itens restantes como *não iniciado* e permitem novas execuções.
  - Downloads de Drivers e GPU unificados em `downloadOfficialFileSafe` (`stream/promises` `pipeline`) com conferência de `Content-Length`, tempo limite por inatividade, validação de allowlist em cada redirecionamento e remoção garantida do arquivo parcial em caso de erro/queda.
  - Interpretação documentada em `windows-exit-codes.ts`: DISM `3010` tratado como sucesso com reinicialização pendente (permitindo a execução do SFC); SFC interpreta mensagens PT/EN (detecta falta de Admin com código 1, impede falso sucesso em *"não conseguiu corrigir alguns deles"* e marca saída desconhecida como *inconclusiva*); códigos WinGet normalizados para 32 bits assinados (`2316632084` → `-1978335212`), corrigindo `-1978335189` (`UPDATE_NOT_APPLICABLE`, não reinicialização) e fechando `stdin` (`ignore`) no `spawn` do WinGet para evitar travamento por termos.
- **Etapa 2 — Limpeza segura em todos os caminhos, Winapp2, escala e quarentena completa** (`src/core/security/volume-safety.ts`, `src/core/windows-mgmt/cleanup-manager.ts`, `src/core/tools/chkdsk-volume.ts`, `src/core/deep-clean/{volume-provider,session-scan-runner,session-plan-runner,winapp2-parser,quarantine-manager,session-controller}.ts`, `src/shared/{types/deep-clean,constants/ipc-channels,schemas/ipc}.ts`, `src/main/ipc/register.ts`, `src/preload/index.ts`, `src/renderer/components/{DeepCleanPreviewTab,deep-clean/useDeepCleanVolumes,deep-clean/DeepCleanControlsPanel,deep-clean/DeepCleanSecondaryPanels}.tsx`, `tests/deep-clean-safety-and-scale-etapa2-v300.test.ts`):
  - Extraída a política única fail-closed `volume-safety.ts` com **allowlist** de barramentos internos fixos (`SATA`, `NVMe`, `ATA`, `ATAPI`, `SAS`, `SCSI`, `RAID` e `Storage Spaces`), bloqueando `Unknown (0)`, `USB (7)`, `iSCSI (9)`, `Virtual (14)`, `File Backed Virtual (15)` e consultas com falha na Limpeza assistida, no Deep Clean (varredura e pré-execução) e no CHKDSK. Erros de permissão (`EACCES`/`EPERM`) no `realpath` agora bloqueiam a pasta (somente `ENOENT` é ignorado).
  - `volume-provider.ts` consulta o `BusType` de cada disco; o seletor exibe *"Externo (USB)"* e não marca discos externos por padrão.
  - `winapp2-parser.ts` agora isola cada `FileKey` com sua própria raiz, padrões e profundidade de recursão, aplica `ExcludeKey` do tipo `PATH` sem padrão à pasta inteira e rejeita a seção quando qualquer `ExcludeKey` não puder ser interpretado.
  - Limite de `candidateIds`/`fileIds` no IPC alinhado para `100.000` (Deep Clean e Duplicados) e eventos de progresso da execução do Deep Clean limitados a no máximo 4/s com payload resumido.
  - Quarentena completa: paginação exposta no IPC e na UI (*Anterior* / *Próxima*), confirmação obrigatória antes de *Expurgar*, botão **Esvaziar quarentena** com confirmação e total em bytes, e diálogo de substituição segura em conflito na restauração.
- **Etapa 1 — Nenhum dado sem registro e nenhum backup perigoso** (`src/core/storage/repositories/deep-clean-repo.ts`, `src/core/storage/database.ts`, `src/core/deep-clean/{quarantine-manager,session-controller}.ts`, `src/core/backup/{imported-backup-validator,backup-service}.ts`, `src/core/optimization-engine/{engine,registry-reader,registry-writer}.ts`, `src/shared/constants/ipc-channels.ts`, `src/main/ipc/register.ts`, `src/preload/index.ts`, `src/renderer/layouts/AppShell.tsx`, `src/renderer/components/deep-clean/DeepCleanSecondaryPanels.tsx`, `src/renderer/pages/HistoryPage.tsx`, `tests/storage-and-backup-safety-etapa1-v300.test.ts`):
  - **Quarentena sem banco**: `insertQuarantineItem`, `markQuarantineRestored` e `markQuarantinePurged` agora lançam `STORAGE_UNAVAILABLE` quando o SQLite está indisponível; `QuarantineManager` recusa a operação **antes** de mover o arquivo, garantindo zero arquivos movidos sem registro. Adicionado banner permanente de banco indisponível no `AppShell` desabilitando ações dependentes e criada a verificação somente leitura de arquivos `.qbin` sem registro (`deep-clean:quarantine-orphans`).
  - **Backup importado seguro**: validada toda a estrutura e limites de tamanho com Zod (`importedBackupFileSchema`, recusando entradas sem `changes`) e exigida correspondência estrita (`hive`, chave, nome, tipo e ação) com `OPTIMIZATION_CATALOG` tanto na importação quanto na reversão (protegendo inclusive snapshots importados legados já presentes no banco), mantendo snapshots locais antigos reversíveis. Texto de importação atualizado para esclarecer que o checksum SHA-256 detecta corrupção sem comprovar origem confiável.
  - **Rollback confiável e preservação de tipos do Registro**: em falha parcial onde o rollback automático também falha, o snapshot **não** é marcado como revertido e informa *"Alteração parcial: reversão pendente"*, permitindo nova tentativa pelo Histórico. `REG_EXPAND_SZ` agora é preservado na reversão, tipos não suportados (`REG_BINARY`, `REG_MULTI_SZ`, etc.) bloqueiam a otimização antes de alterar o Registro, e `WindowsRegistryReader` diferencia *Acesso negado* de *"valor não existe"* impedindo reversões destrutivas.

## [2.1.3] - 2026-12-24

### Corrigido
- **Etapa 4 — Histórico da manutenção visível e aviso honesto ao fechar** (`src/shared/constants/ipc-channels.ts`, `src/shared/schemas/ipc.ts`, `src/preload/index.ts`, `src/main/ipc/register.ts`, `src/core/tools/maintenance-service.ts`, `src/renderer/components/history/MaintenanceHistorySection.tsx`, `src/renderer/pages/HistoryPage.tsx`, `src/renderer/components/SystemMaintenanceTab.tsx`, `src/main/windows/close-guard.ts`, `tests/maintenance-history-and-close-etapa4-v213.test.ts`):
  - Exposto canal IPC somente leitura `maintenance:history` validado com Zod (`limit` 1..200) e sanitizado no processo principal (sem identificador completo de volume nem caminho com nome de usuário).
  - Criada a seção **"Manutenção do sistema"** na página *Histórico* (`MaintenanceHistorySection.tsx`) agrupada por execução (`runId`), exibindo operação, data, duração, resultado, código de saída, motivo de encerramento e estado vazio claro. A tabela dedicada `maintenance_runs` passou a ser o registro principal da manutenção, eliminando a duplicação no histórico geral (`operations`).
  - Adicionado aviso dispensável na aba *Manutenção do sistema* quando existem registros com *"Resultado desconhecido"* após encerramento inesperado, com atalho **Abrir Histórico** e sem jamais repetir operações automaticamente.
  - Atualizado o texto do diálogo ao fechar o CoreShift durante manutenção (`close-guard.ts`) para informar honestamente que o reparo pode ser interrompido ou continuar em segundo plano, que o resultado não será registrado no histórico e que o recomendado é aguardar a conclusão.
- **Etapa 3 — Duplicados: remoção confirmada com cópia mantida de conteúdo diferente** (`src/core/duplicates/duplicates-removal-service.ts`, `tests/duplicates-removal-etapa3-v213.test.ts`):
  - Extraída a regra compartilhada `hasIdenticalKeptCopy(fileToMove, keptFiles)` usada tanto em `previewRemoval` quanto em `verifyAtLeastOneKeptCopy`, exigindo o mesmo SHA-256 apenas quando existe cópia idêntica **entre os arquivos que ficam** (e não no grupo inteiro incluindo arquivos que também estão sendo removidos).
  - Quando não há cópia idêntica entre os arquivos que ficam e `confirmDifferentContent` foi confirmado, exige pelo menos um arquivo mantido existente, comum (`lstat`), sem divergência de tamanho/data e com SHA-256 íntegro (quando registrado).
  - Mantida a recusa quando uma cópia idêntica mantida na prévia some ou muda (mesmo com `confirmDifferentContent: true`) e diferenciados os motivos de pulo (*cópia idêntica mantida sumiu ou mudou* vs. *nenhum arquivo mantido do grupo está íntegro*).
- **Etapa 2 — Falso "Exige execução como Administrador" e CHKDSK `/f`** (`src/core/security/elevation-error.ts`, `src/core/tools/{maintenance-service,chkdsk-volume,tools-service}.ts`, `src/core/deep-clean/windows-official-actions.ts`, `src/core/windows-mgmt/{apps-manager,debloat-restore-service,apps-updater}.ts`, `src/shared/types/maintenance.ts`, `src/renderer/components/SystemMaintenanceTab.tsx`, `tests/elevation-and-chkdsk-etapa2-v213.test.ts`):
  - Criado o helper compartilhado `isElevationRequiredError` / `isUacDeniedOrCanceledError`: código `740` é a prova principal; código `0` **nunca** é tratado como falta de elevação (eliminando o falso positivo em builds terminados em `.740`, como `Versão da Imagem: 10.0.26300.740` no DISM); para outros códigos diferentes de `0`, aceita apenas padrões explícitos de erro (`Erro: 740`, `Error: 740`, `0x2e4`, `0x800702e4` e mensagens oficiais), nunca números de versão.
  - Aplicado o helper em `maintenance-service.ts`, `windows-official-actions.ts`, `tools-service.ts`, `apps-manager.ts`, `debloat-restore-service.ts` e `apps-updater.ts` (corrigindo a busca sem limite de palavra por `1223|740` mantendo a detecção real de UAC recusado).
  - Em `chkdsk /f` no volume do Windows: mantido sem resposta automática e sem alterar `BootExecute`, adicionado aviso na revisão de que o app pode não conseguir agendar o reparo e, quando o agendamento não for comprovado, exibido *"Agendamento não confirmado"* com o comando manual (`chkdsk <unidade> /f`) e botão **Copiar comando**.
  - Removidas todas as sobras de fallback `'C:'` na aba de manutenção (`SystemMaintenanceTab.tsx`): exibe *"unidade não confirmada"* e mantém `chkdsk /f` desabilitado quando a unidade do Windows não foi confirmada.
- **Etapa 1 — Proteção real da pasta TEMP em disco externo/removível ligada no app** (`scripts/powershell/drive-volume-info.ps1`, `src/core/security/powershell.ts`, `src/core/windows-mgmt/cleanup-manager.ts`, `src/core/tools/maintenance-service.ts`, `src/main/main.ts`, `tests/temp-volume-protection-etapa1-v213.test.ts`):
  - Criado script PowerShell embutido somente leitura `drive-volume-info.ps1` (validando a letra como `^[A-Z]:$` e consultando exclusivamente essa unidade, sem consultar outros discos) e fábrica `createAppCleanupManager` usada por `src/main/main.ts` para ligar `createSystemDriveVolumeResolver()` à instância real do `CleanupManager` (atendendo tanto a tela de Limpeza quanto a Manutenção do sistema).
  - Alterada `validateCleanupRootPath` para modo **fail-closed**: se `volumeInfo` estiver ausente, `driveType` for nulo ou a consulta falhar/estourar o tempo, bloqueia com *"Não foi possível confirmar o tipo do disco"*; exceção apenas para a unidade confirmada do Windows (`Win32_OperatingSystem.SystemDrive`) quando somente o barramento estiver indisponível.
  - Só marca `isSecondaryInternalDrive` (*outro disco interno*) quando a consulta confirma disco fixo (`DriveType=3`) com barramento interno não removível.
  - Adicionada validação do caminho real (`realpath`) em `scan()` e imediatamente antes de excluir em `executePlan()`, bloqueando junções/atalhos em `C:` que apontem para discos externos, removíveis ou de rede.
  - Adicionada suíte `tests/temp-volume-protection-etapa1-v213.test.ts` (**374 testes em 87 suítes**).

## [2.1.2] - 2026-12-23

### Segurança e Dependências
- **Etapa 7 — Atualização do Electron (45.6.1 → 45.8.2) e dependências do PR #2** (`package.json`, `package-lock.json`):
  - Atualizadas as dependências de desenvolvimento acompanhando o PR #2 do Dependabot: `electron` (`^45.6.1` → `^45.8.2`), `typescript` (`^7.0.2` → `^7.1.2`), `vite` (`^8.4.1` → `^8.4.4`, resolvido em `8.4.6`), `lucide-react` (`^1.87.0` → `^1.94.0`), `@types/node` (`^26.6.11` → `^26.6.12`) e `@types/react` (`^19.3.3` → `^19.3.4`).
  - Correções de segurança/estabilidade incluídas no Electron `45.6.1 → 45.8.2`: atualizações do Chromium (`156.0.8078.149` → `156.0.8078.157` → `156.0.8078.159`), Node.js `v24.24.0` e backports de ANGLE, Chromium, Dawn, ICU, PDFium, Skia, V8 e WebRTC.
  - Confirmado que `sandbox: true`, `contextIsolation: true`, `nodeIntegration: false` e a CSP permanecem inalterados; validado com `npm ci`, `npm run typecheck`, `npm run build` e 3 execuções seguidas da suíte completa (**368 testes em 86 suítes**). `npm audit`: 7 moderados antes e 7 moderados depois (0 em produção via `npm audit --omit=dev`).

### Corrigido
- **Etapa 6 — Quarentena: streaming > 2 GiB, segurança entre discos, paginação > 300 itens e textos reais** (`src/core/deep-clean/quarantine-manager.ts`, `src/core/storage/{database,repositories/deep-clean-repo}.ts`, `src/shared/types/deep-clean.ts`, `src/renderer/components/{deep-clean/DeepCleanPlanReviewPanel,deep-clean/DeepCleanSecondaryPanels,duplicates/DuplicatesTab,history/DuplicateRemovalsHistorySection}.tsx`, `tests/quarantine-etapa6-v212.test.ts`):
  - Substituído `readFile` por SHA-256 em fluxo (`computeFullHash`) em `quarantineFile` e `restoreItem`, suportando arquivos acima de 2 GiB com memória constante (sem `ERR_FS_FILE_TOO_LARGE`).
  - Em movimentos entre discos (`EXDEV`), verifica espaço livre no destino antes de copiar e valida o SHA-256 da cópia antes de remover a origem (apagando apenas a cópia em caso de divergência); na restauração com substituição (`overwrite: true`), nunca destrói o arquivo existente antes de a cópia restaurada estar validada; em falha do banco ao registrar o item, devolve automaticamente o arquivo ao local original sem deixar órfãos na quarentena.
  - Substituída a soma limitada aos 300 primeiros itens por `COUNT(*)` e `SUM(size_bytes)` direto no SQLite (`getActiveQuarantineTotals`), com paginação (`page`, `pageSize`, `totalPages`) em `listSummary`.
  - Atualizados os textos de espaço para *"Espaço a liberar após esvaziar a quarentena"* / *"Espaço a liberar após esvaziar a Lixeira"* na confirmação, no resultado e no Histórico, com exibição do espaço ocupado atualmente pela quarentena e atalho **Gerenciar quarentena**.
  - Corrigido o texto de retenção de 14 dias (confirmando que não existe exclusão automática): os itens permanecem até serem esvaziados manualmente, com destaque visual **Mais de 14 dias** para os que passaram da referência.
  - Adicionada suíte `tests/quarantine-etapa6-v212.test.ts` (**368 testes em 86 suítes**).
- **Etapa 5 — Arquivos duplicados: conferência da cópia mantida, resumo completo no processo principal e gravação incremental** (`src/core/duplicates/duplicates-removal-service.ts`, `src/core/storage/{database,repositories/duplicate-removals-repo}.ts`, `src/shared/{types/duplicates,constants/ipc-channels,schemas/ipc}.ts`, `src/main/ipc/register.ts`, `src/preload/index.ts`, `src/renderer/components/duplicates/DuplicatesTab.tsx`, `tests/duplicates-safety-etapa5-v212.test.ts`):
  - Antes de mover cada arquivo selecionado, `DuplicatesRemovalService` confirma no disco que pelo menos uma cópia não selecionada do mesmo grupo existe, é arquivo comum (rejeitando links/junções), não foi alterada e, quando havia cópia idêntica no grupo, mantém o mesmo SHA-256 (com cache de hash por cópia mantida e rechecagem de `lstat` antes de cada movimento); caso contrário, pula com *"A cópia que seria mantida não existe mais ou foi alterada"*.
  - Adicionado canal IPC `duplicates:removal-preview` calculando no processo principal o resumo completo de **todos** os arquivos selecionados (independente de página ou filtro atual), informando na confirmação quantos arquivos e grupos estão fora da página/filtro visível.
  - Listados na confirmação todos os arquivos selecionados sem cópia idêntica mantida (tanto em grupos **Conteúdo diferente** quanto **Parcialmente idêntico**), exigindo confirmação específica (`confirmDifferentContent: true`) validada também no processo principal.
  - Lote de remoção agora é gravado em `duplicate_removals` **antes** do primeiro movimento e atualizado com SHA-256 íntegro após cada arquivo movido, garantindo que arquivos já movidos apareçam no Histórico mesmo em caso de interrupção no meio do lote.
  - Adicionada suíte `tests/duplicates-safety-etapa5-v212.test.ts` (**364 testes em 85 suítes**).
- **Etapa 4 — Seleção padrão segura, proteção da pasta TEMP e histórico antes/depois (SQLite v12)** (`src/core/windows-mgmt/cleanup-manager.ts`, `src/core/storage/{migrations,database}.ts`, `src/core/storage/repositories/maintenance-runs-repo.ts`, `src/core/tools/maintenance-service.ts`, `src/shared/types/maintenance.ts`, `src/renderer/components/SystemMaintenanceTab.tsx`, `tests/maintenance-etapa4-v212.test.ts`):
  - Substituído *"Selecionar manutenção completa"* por **Selecionar verificação e reparo** (`DISM`, `SFC`, `chkdsk /scan` e `DNS`), deixando `chkdsk /f` e limpeza de temporários apenas por seleção individual; a revisão passou a exibir comando, unidade/alvo, se altera o sistema e se pode exigir reinicialização.
  - Adicionada validação `validateCleanupRootPath` bloqueando `%TEMP%` em rede (UNC ou mapeada), na raiz de um volume ou em disco externo/removível, destacando quando `%TEMP%` está em outro disco interno e revalidando a raiz imediatamente antes de excluir em `executePlan` (bloqueando se a pasta mudou após a revisão).
  - Adicionada migração SQLite **v12** (`maintenance_runs`) preservando registros existentes: o início é gravado **antes** de executar (bloqueando operações que alteram o sistema se a gravação falhar) e o resultado ao terminar (avisando sem repetir se falhar); itens não iniciados também são registrados; operações deixadas em `'started'` após encerramento abrupto do app passam automaticamente para **Resultado desconhecido** (`unknown-result`) sem reexecução automática; o relatório exportado oculta nomes de usuário, GUIDs completos de volume e números de série.
  - Adicionada suíte `tests/maintenance-etapa4-v212.test.ts` (**360 testes em 84 suítes**).
- **Etapa 3 — CHKDSK com unidade confirmada por fonte do sistema, plano ligado ao volume e códigos documentados** (`scripts/powershell/windows-volume-info.ps1`, `src/core/security/powershell.ts`, `src/core/tools/{chkdsk-volume,maintenance-service}.ts`, `src/shared/{types/maintenance,schemas/ipc}.ts`, `src/renderer/components/SystemMaintenanceTab.tsx`, `tests/{chkdsk-volume-etapa3-v212,updates-and-maintenance}.test.ts`):
  - Adicionado script PowerShell embutido somente leitura `windows-volume-info.ps1` consultando exclusivamente `Win32_OperatingSystem.SystemDrive` e resolvendo apenas esse volume (sem consultar discos externos/removíveis).
  - Removido o fallback para `C:` em `detectWindowsSystemDrive`; `validateWindowsVolumeTarget` compara `SystemDrive` com `Win32_OperatingSystem.SystemDrive` e bloqueia CHKDSK quando ausente, vazio, inválido, divergente, USB, removível, RAW, somente leitura ou sem `volumeId`.
  - Vinculado o plano de execução ao `expectedSystemVolumeId` (opaco, nunca letra/caminho do renderer) e revalidado o volume imediatamente antes de cada CHKDSK, bloqueando se o volume mudar entre a revisão e a execução.
  - Alinhada a interpretação dos códigos do CHKDSK (`0`, `1`, `2`, `3` e outros) à documentação oficial da Microsoft conforme `/scan` vs `/f`; agendamento para o próximo boot só é exibido mediante evidência independente de idioma pela leitura somente leitura de `BootExecute` antes e depois (caso contrário exibe *"Agendamento não confirmado"*).
  - Na mesma fila, `/scan` sem erros (`0`) marca `/f` como **Não necessário** (`not-needed`) sem executá-lo; `/scan` com indícios ou falha mantém `/f` em `awaiting-decision`.
  - Atualizado o teste legado em `tests/updates-and-maintenance.test.ts` (que antes aceitava código 0 + texto em inglês como prova de agendamento) para a nova regra baseada em `BootExecute`, e adicionada suíte `tests/chkdsk-volume-etapa3-v212.test.ts` (**357 testes em 83 suítes**).
- **Etapa 2 — Execução longa sem encerramento forçado em 2 minutos, progresso real e aviso ao fechar** (`src/core/security/exec.ts`, `src/core/tools/maintenance-service.ts`, `src/shared/types/maintenance.ts`, `src/main/windows/{close-guard,main-window}.ts`, `src/main/main.ts`, `src/renderer/components/SystemMaintenanceTab.tsx`, `tests/maintenance-long-exec-etapa2-v212.test.ts`):
  - Criado caminho separado `runLongBinary` (exclusivo para `dism`, `sfc` e `chkdsk`, mantendo a mesma allowlist absoluta em System32 e `shell: false`) que nunca encerra reparos à força por tempo limite: ao passar de 120 s, sinaliza **Demorando mais que o normal** e continua até o término natural, mantendo o teto de 120 s em `runBinary` para comandos rápidos.
  - Adicionado `BoundedTailBuffer` (64 KiB por stream, retendo o final da saída) para leitura em fluxo com memória estritamente limitada e `parseCommandProgressPct` exibindo porcentagem somente quando reportada pelo comando (caso contrário `"Progresso: Não disponível"`), junto ao tempo decorrido.
  - Separados os motivos de encerramento em `ExecTerminationReason` (`completed`, `native-exit-code`, `timeout`, `requested-termination`, `output-limit-exceeded`, `spawn-error`) sem atribuir todo `killed` a `TIMEOUT` e sem afirmar que reparos do Windows foram desfeitos.
  - Adicionado `confirmCloseDuringMaintenance` ao fechar a janela enquanto há manutenção em andamento, avisando que fechar o CoreShift não interrompe reparos já iniciados pelo Windows.
  - Adicionada suíte `tests/maintenance-long-exec-etapa2-v212.test.ts` (**348 testes em 82 suítes**).
- **Etapa 1 — Fila de manutenção: SFC condicionado a sucesso explícito do DISM e reserva síncrona da fila** (`src/core/tools/maintenance-service.ts`, `src/shared/types/maintenance.ts`, `src/renderer/components/SystemMaintenanceTab.tsx`, `tests/maintenance-queue-etapa1-v212.test.ts`):
  - Alterada a regra do `sfc /scannow` na fila para exigir **sucesso explícito** do `DISM /RestoreHealth` (`hasDismInQueue && !dismSucceeded`): qualquer falha do DISM (código de erro, `TIMEOUT`, exceção do executor, acesso negado ou cancelamento) mantém o SFC em `awaiting-decision` sem executá-lo, preservando o SFC individual.
  - Adicionada reserva síncrona imediata da fila em `startMaintenance` **antes de qualquer `await`** (inclusive criação do ponto de restauração), recusando pedidos simultâneos com `MAINTENANCE_ALREADY_RUNNING` e garantindo liberação da fila em todos os caminhos de saída, inclusive quando `createRestorePoint()` falha ou lança exceção.
  - Adicionado estado `creating` em `RestorePointStatus`: a tela **Manutenção do sistema** exibe o aviso *"Criando ponto de restauração do Windows…"* e mantém os botões de execução desabilitados durante a criação do ponto de restauração.
  - Adicionada suíte `tests/maintenance-queue-etapa1-v212.test.ts` (**342 testes em 81 suítes**).

## [2.1.1] - 2026-12-15

### Qualidade e Manutenibilidade
- **Etapa 4 — Estabilização do teste de layout e divisão estrutural de `apps-manager.ts`** (`tests/layout-alignment-etapa1-v201.test.ts`, `src/core/windows-mgmt/{apps-manager,apps-metadata,debloat-inventory,debloat-snapshot-builder}.ts`):
  - Estabilizado `tests/layout-alignment-etapa1-v201.test.ts` sem afrouxar nenhuma tolerância: espera `document.fonts.ready` antes de medir `getBoundingClientRect()`, aumenta `--virtual-time-budget` para `8000` ms (`timedOut > 6500` ms) e repete 1 vez com log explícito caso `#cs-layout-measure` falte ou estoure o tempo sob carga. Validado em **10 execuções seguidas** da suíte completa (**334/334 testes em 80 suítes**).
  - Dividido `src/core/windows-mgmt/apps-manager.ts` (antes com 1.183 linhas) de forma puramente estrutural em 4 módulos abaixo de 600 linhas, sem alterar comportamento, textos ou IPC: `apps-metadata.ts` (217 linhas), `debloat-inventory.ts` (425 linhas), `debloat-snapshot-builder.ts` (200 linhas) e `apps-manager.ts` (427 linhas, mantendo todos os re-exports públicos).

### Segurança
- **Etapa 3 — Bloqueio de execução ao "Abrir no aplicativo padrão" em Arquivos duplicados** (`src/shared/lib/safe-open-file.ts`, `src/main/ipc/register.ts`, `src/renderer/components/duplicates/DuplicatePreviewAndCompare.tsx`, `tests/safe-open-file-etapa3-v211.test.ts`):
  - Criada allowlist fechada `SAFE_OPEN_EXTENSIONS` em `src/shared/lib/safe-open-file.ts` cobrindo apenas tipos seguros de visualização (imagens raster, vídeos, áudio, documentos sem macros, textos e compactados) e bloqueando qualquer arquivo executável, instalador, script, atalho, biblioteca ou arquivo de registro/painel de controle (`.exe`, `.msi`, `.bat`, `.cmd`, `.ps1`, `.psm1`, `.vbs`, `.js`, `.lnk`, `.url`, `.scr`, `.com`, `.reg`, `.cpl`, `.msc`, `.dll`, `.sys`, `.jar`, `.hta`, `.wsf`, `.appx`, `.msix`, entre outros), inclusive com maiúsculas (`.EXE`), extensão dupla (`foto.jpg.exe`), pontos/espaços finais e NTFS Alternate Data Streams (`foto.jpg:evil.exe`).
  - Aplicada validação `assertSafeToOpenInDefaultApp` no processo principal (`handleDuplicatesOpenFile` em `src/main/ipc/register.ts`) antes de `shell.openPath`.
  - Atualizados `DuplicateFilePreviewPanel` e `DuplicateSideBySideComparePanel` para ocultar o botão **Abrir no aplicativo padrão** / **Abrir** nesses arquivos, mantendo apenas **Mostrar na pasta** com a nota *"Arquivos executáveis não são abertos pelo CoreShift"*.
  - Auditados os outros 2 usos de `shell.openPath` no projeto (`register.ts:76` pasta de logs do CoreShift e `register.ts:496` pasta de backup de driver gerenciada pelo `DriverBackupManager`), confirmando que abrem apenas pastas do próprio CoreShift.
  - Adicionada suíte `tests/safe-open-file-etapa3-v211.test.ts` (**334 testes em 80 suítes**).

### Alterado
- **Etapa 2 — "Arquivos duplicados" movido para aba dentro de Limpeza** (`src/renderer/components/duplicates/DuplicatesTab.tsx`, `src/renderer/pages/{CleanupPage,DuplicatesPage}.tsx`, `src/renderer/lib/navigation.ts`, `src/renderer/stores/useAppStore.ts`, `src/renderer/App.tsx`, `src/renderer/components/history/DuplicateRemovalsHistorySection.tsx`, `tests/{duplicates-tab-etapa2-v211,navigation-etapa3,integration}.test.ts`):
  - Removido **Arquivos duplicados** como item próprio da barra lateral (o grupo **Limpar e manter** volta a ter 5 itens: *Limpeza*, *Debloat*, *Aplicativos*, *Drivers* e *Ferramentas*) e adicionado como 4ª aba de **Limpeza** (*Limpeza assistida*, *Deep Clean*, *Análise de armazenamento* e *Arquivos duplicados*).
  - Mantida compatibilidade total com a rota legada `'duplicates'`: qualquer navegação para `'duplicates'` redireciona para **Limpeza** com a aba **Arquivos duplicados** selecionada; o atalho *Abrir em Arquivos duplicados* na Análise de armazenamento e o novo atalho *Abrir Arquivos duplicados* na seção de histórico de duplicados abrem diretamente essa aba.
  - Trocar entre as abas da **Limpeza** não cancela uma busca de duplicados em andamento: o rótulo da aba exibe **Arquivos duplicados (buscando…)** enquanto a busca roda em segundo plano e o estado/resultado é restaurado ao voltar para a aba.
  - Adicionada suíte `tests/duplicates-tab-etapa2-v211.test.ts` (**330 testes em 79 suítes**).

### Corrigido
- **Etapa 1 — Pasta escolhida no diálogo de "Arquivos duplicados" salva corretamente nas origens e exclusões** (`src/shared/types/dialogs.ts`, `src/shared/lib/duplicate-folders.ts`, `src/main/ipc/handlers/dialogs.ts`, `src/main/ipc/register.ts`, `src/shared/{constants/ipc-channels,schemas/ipc}.ts`, `src/preload/index.ts`, `src/renderer/pages/DuplicatesPage.tsx`, `src/renderer/components/duplicates/DuplicateConfigPanel.tsx`, `tests/duplicates-folder-dialog-etapa1-v211.test.ts`):
  - Criado diálogo próprio `pickDuplicatesFolderDialog` com título *"Selecionar pasta para procurar arquivos duplicados"*, `properties: ['openDirectory', 'multiSelections']` e retorno `{ selected: boolean; paths: string[] }`.
  - Unificados os tipos de retorno dos diálogos nativos em `src/shared/types/dialogs.ts` (`PickDuplicatesFolderResult`, `PickStorageRootResult`, `SaveFileDialogResult`, `CheckFoldersResult`), importados no processo principal, preload e renderer com teste de igualdade exata de tipos (`AssertEqual`).
  - Atualizados `handleAddRoot` e `handleAddExcluded` para ignorar pastas repetidas (case-insensitive e sem barra final) e avisar sem duplicar quando uma pasta está contida dentro de outra ou contém uma origem já adicionada.
  - Garantida a convivência entre a configuração salva em `localStorage` e a pasta recebida pelo atalho *Abrir em Arquivos duplicados* da Análise de armazenamento; pastas salvas que não existem mais são verificadas via `duplicates:check-folders`, marcadas como **Pasta não encontrada** e ignoradas ao iniciar a busca; botão **Iniciar busca** desabilitado exibe o motivo **Adicione pelo menos uma pasta**.
  - Adicionada suíte `tests/duplicates-folder-dialog-etapa1-v211.test.ts` (**325 testes em 78 suítes**).

### Registro de incidente (Release v2.1.0)
- Na revisão da release `v2.1.0`, identificou-se que o `.exe` publicado (`fbf2b0f6…c7f4`) veio do build local em vez do artefato gerado pelo workflow do CI (`e7d2a71f…8607`, run `49619332797`, que consta no `SHA256SUMS.txt` com atestado). A partir da `v2.1.1`, reforça-se o processo de nunca substituir assets de release manualmente: os assets publicados devem vir exclusivamente do workflow de release do GitHub Actions.

## [2.1.0] - 2026-12-15

### Adicionado
- **Etapa 6 — Remoção reversível dos duplicados (quarentena e Lixeira) e restauração pelo Histórico** (`src/core/duplicates/duplicates-removal-service.ts`, `src/core/storage/{migrations,database}.ts`, `src/core/storage/repositories/duplicate-removals-repo.ts`, `src/shared/{types/duplicates,constants/ipc-channels,schemas/ipc}.ts`, `src/main/{main,ipc/register,ipc/handlers/types}.ts`, `src/preload/index.ts`, `src/renderer/pages/{DuplicatesPage,HistoryPage}.tsx`, `src/renderer/components/history/{DuplicateRemovalsHistorySection,index}.tsx`, `tests/duplicates-removal-etapa6-v210.test.ts`):
  - Adicionadas ações reversíveis **Mover para a quarentena** (padrão, reaproveitando `QuarantineManager` com SHA-256) e **Mover para a Lixeira** (`shell.trashItem`), sem oferecer exclusão definitiva nesta versão.
  - Confirmação obrigatória via `ConfirmDialog` exibindo quantidade de arquivos e grupos, espaço liberado estimado, quantos arquivos permanecem em cada grupo e aviso destacado quando houver itens de grupos **Conteúdo diferente**.
  - Revalidação anti-TOCTOU antes de mover cada arquivo (tamanho, data de modificação e SHA-256 quando calculado), pulando e informando arquivos alterados ou ausentes, além de validação obrigatória no processo principal (`enforceKeepOnePerGroup`) garantindo que nenhum grupo fique sem arquivo.
  - Adicionada migração SQLite **v11** (`duplicate_removals`) protegida por SHA-256 e nova origem **Duplicados** no filtro do **Histórico e restauração**: itens da quarentena restauram ao caminho original com proteção contra colisão de nome (pedindo confirmação antes de sobrescrever), enquanto itens enviados para a Lixeira exibem *Restaurar pela Lixeira do Windows* com o caminho original.
  - Adicionada suíte `tests/duplicates-removal-etapa6-v210.test.ts` (**322 testes em 77 suítes**).
- **Etapa 5 — Tela de Arquivos duplicados com visualização, comparação lado a lado e seleção segura** (`src/renderer/pages/DuplicatesPage.tsx`, `src/renderer/components/duplicates/{DuplicateConfigPanel,DuplicatePreviewAndCompare,DuplicateThumbnail}.tsx`, `src/core/duplicates/thumbnail-service.ts`, `src/shared/lib/duplicate-selection.ts`, `src/renderer/{lib/navigation,stores/useAppStore,App,components/StorageAnalyzerTab}.tsx`, `src/shared/{constants/ipc-channels,schemas/ipc}.ts`, `src/main/{main,ipc/register,ipc/handlers/types}.ts`, `src/preload/index.ts`, `tests/duplicates-ui-etapa5-v210.test.ts`):
  - Adicionada a rota **Arquivos duplicados** (`RouteId = 'duplicates'`) no grupo **Limpar e manter** do menu lateral; a aba de duplicados na **Análise de armazenamento** passou a exibir resumo com o botão **Abrir em Arquivos duplicados** levando a pasta analisada como origem.
  - Construída a configuração da busca com seletor de pastas de origem e exclusões, critérios combináveis (`SegmentedControl`/`Checkbox`), resumo legível antes de iniciar e persistência automática da última configuração usada.
  - Construída a lista de grupos paginada com filtros por conteúdo, tipo, pasta e busca, pré-visualização por arquivo e modo **Comparar lado a lado** (2 a 4 arquivos com diferenças de tamanho, data, captura EXIF, dimensões, câmera e SHA-256 destacadas).
  - Implementado `DuplicateThumbnailService` no processo principal (`nativeImage.createThumbnailFromPath` + fallback `app.getFileIcon`) servindo PNG em `data:` por IPC **sem liberar `file://`**, validando estritamente que o caminho pertence à sessão atual e limitando o cache LRU (`120` itens / `512 KB`); ações **Abrir no aplicativo padrão** (`shell.openPath`) e **Mostrar na pasta** (`shell.showItemInFolder`) também validadas contra a sessão ativa.
  - Implementadas regras de seleção automática (*manter mais recente*, *mais antigo*, *caminho mais curto*, *pasta escolhida*, *maior resolução*) com garantia compartilhada (`enforceKeepOnePerGroup`) de manter sempre pelo menos 1 arquivo por grupo e bloqueio de seleção automática para grupos **Conteúdo diferente**.
  - Adicionada suíte `tests/duplicates-ui-etapa5-v210.test.ts` e atualizados os testes de navegação (**320 testes em 76 suítes**).
- **Etapa 4 — Motor de busca de arquivos duplicados (`src/core/duplicates/`)** (`src/shared/types/duplicates.ts`, `src/core/duplicates/{content-hasher,exif-reader,criteria,duplicates-service}.ts`, `src/core/deep-clean/storage-analyzer.ts`, `src/shared/{constants/ipc-channels,schemas/ipc}.ts`, `src/main/{main,ipc/register,ipc/handlers/types,ipc/handlers/subscriptions}.ts`, `src/preload/index.ts`, `tests/duplicates-engine-etapa4-v210.test.ts`):
  - Extraído o motor de conteúdo em estágios (tamanho → pré-hash 4 KB → SHA-256 completo) para `src/core/duplicates/content-hasher.ts`, reaproveitado pela Análise de armazenamento (`storage-analyzer.ts`).
  - Criado motor configurável com critérios combináveis: **Nome** (*Nome exato*, *Ignorar maiúsculas/minúsculas*, *Ignorar sufixos de cópia* como `(1)`, `- Cópia`, `_copy`, `copy 2`, e *Comparar sem a extensão*), **Tipo** (*Mesma extensão* com equivalências `.jpg`/`.jpeg`, `.tif`/`.tiff`, `.htm`/`.html`, além de filtros por grupo ou lista própria), **Data** (modificação, criação ou captura EXIF com tolerâncias *Mesmo instante*, *Mesma hora*, *Mesmo dia*, *Até N horas*, *Até N dias* e *Ignorar data*), **Mesmo tamanho** e **Mesmo conteúdo**.
  - Implementado leitor próprio de EXIF para JPEG (`src/core/duplicates/exif-reader.ts`, sem dependências novas) lendo apenas os primeiros 128 KB (APP1 `DateTimeOriginal`, `Make`, `Model`, dimensões e fallback SOF0/SOF2), com fallback para data de modificação e flag `captureDateUnavailable` em formatos sem EXIF.
  - Suporte completo ao cenário da câmera: grupos formados sem critério de conteúdo têm o SHA-256 calculado em segundo plano (com cancelamento) e são classificados como **Conteúdo idêntico**, **Conteúdo diferente** (`autoSelectable: false`) ou **Parcialmente idêntico** (com subgrupos).
  - Enumeração segura ignorando links simbólicos/reparse points e hard links (`dev:ino`), exclusão padrão de pastas do sistema e quarentena, validação de pastas locais no processo principal, limites de memória documentados, paginação sem teto de 150 grupos e IPC validado por Zod `.strict()`.
  - Adicionada suíte `tests/duplicates-engine-etapa4-v210.test.ts` (**317 testes em 75 suítes**).
- **Etapa 3 — Restauração de remoções do Debloat pelo Histórico e restauração** (`src/core/windows-mgmt/{debloat-restore-service,winget-adapter}.ts`, `src/shared/{types/debloat-backup,constants/ipc-channels,schemas/ipc}.ts`, `src/main/{main,ipc/register,ipc/handlers/types,ipc/handlers/subscriptions}.ts`, `src/preload/index.ts`, `src/renderer/pages/HistoryPage.tsx`, `src/renderer/components/history/{DebloatSnapshotPanels,DebloatSnapshotListSection,index}.tsx`, `tests/debloat-restore-etapa3-v210.test.ts`):
  - Adicionado filtro de origem na tela **Histórico e restauração** (**Todos**, **Otimizações**, **Debloat**) exibindo snapshots de Debloat com a mesma área expandida (**Itens** e **Comparação com o estado atual**: *Removido*, *Presente de novo*, *Restaurado em…*).
  - Implementado `DebloatRestoreService` com fila sequencial item a item, botão **Parar depois do atual**, tratamento de código `3010` do DISM (sucesso com reinício pendente) e `740` (elevação necessária), pós-verificação de presença antes de marcar como restaurado e compartilhamento do `WinGetQueueLock` com *Instalar essenciais* e *Atualizar aplicativos*.
  - Adicionado aceite explícito e obrigatório dos termos da origem `msstore` do `winget` dentro do `ConfirmDialog` antes da primeira reinstalação pela Microsoft Store (nunca aceito em silêncio).
  - Segurança do IPC: canal `debloat-snapshots:restore` validado por esquema Zod `.strict()` recebendo apenas `snapshotId`, `itemId?`, `confirmed: true` e `acceptMsStoreTerms?`; comandos e identificadores vêm exclusivamente do snapshot persistido no processo principal (rejeitando snapshots com SHA-256 inválido ou campos extras do renderer), sempre sem `shell`.
  - Adicionada suíte `tests/debloat-restore-etapa3-v210.test.ts` (**312 testes em 74 suítes**).
- **Etapa 2 — Registro de restauração (snapshot SHA-256) e classe de restauração antes de cada remoção do Debloat** (`src/shared/types/{debloat-backup,management}.ts`, `src/core/storage/{migrations,database}.ts`, `src/core/storage/repositories/debloat-snapshots-repo.ts`, `src/core/windows-mgmt/{debloat-catalog,debloat-snapshot-service,apps-manager}.ts`, `src/main/main.ts`, `src/renderer/components/{ui/ChangeNote,AppListItemCard,DebloatInventoryView}.tsx`, `tests/debloat-snapshot-etapa2-v210.test.ts`):
  - Adicionada migração SQLite **v10** (`debloat_snapshots`) sem alterar migrações anteriores (v1–v9), armazenando snapshots de remoção do Debloat protegidos por SHA-256 (mesmo padrão dos snapshots de otimização) com escopo, identificador técnico, versão/publicador, estado anterior, `PackageFullName`, `PackageFamilyName`, `InstallLocation`, flag de pacote provisionado/outro usuário, estado e presença de payload no disco para recursos opcionais, estado de capacidades e receita completa de restauração.
  - Implementado classificador `classifyDebloatRestoration` nas três classes oficiais (**Restauração local (sem internet)**, **Reinstalação pela internet** e **Sem restauração automática**), exibido antes da remoção no `ChangeNote` de cada linha, no detalhe expansível, nas confirmações individual/elevada e no resumo da prévia em lote (incluindo aviso explícito sobre dependência de internet e disponibilidade no build atual do Windows para itens de internet).
  - Enriquecido `debloat-catalog.ts` com 28 IDs oficiais de produto da Microsoft Store verificados em `apps.microsoft.com/detail` com evidência registrada; itens sem confirmação ou descontinuados permanecem explicitamente em **Sem restauração automática**.
  - Integrado snapshot obrigatório antes de cada remoção (individual, em lote e elevada) no `AppsManager`: se a gravação do snapshot falhar, a remoção é bloqueada imediatamente sem chamar `Remove-AppxPackage` nem `DISM`.
  - Adicionada suíte `tests/debloat-snapshot-etapa2-v210.test.ts` (**308 testes em 73 suítes**).

### Corrigido / Refatorado
- **Etapa 1 — Estabilização definitiva do teste de layout e modularização da `HistoryPage`** (`tests/layout-alignment-etapa1-v201.test.ts`, `src/renderer/pages/HistoryPage.tsx`, `src/renderer/components/history/*`, `src/renderer/components/SnapshotDetailPanels.tsx`):
  - Eliminada a corrida de rede em `tests/layout-alignment-etapa1-v201.test.ts`: as medidas agora são gravadas no próprio DOM em `<script type="application/json" id="cs-layout-measure">` e lidas diretamente da saída de `--dump-dom` (sem `fetch` POST), com diagnóstico detalhando rota, tamanho de janela e trecho do DOM em caso de ausência. Avaliada a remoção de `--no-sandbox` (mantida com comentário explicativo porque o Edge headless exige a flag no ambiente Windows sandboxed).
  - Dividida `src/renderer/pages/HistoryPage.tsx` (de 1.072 para 614 linhas) em módulos especializados em `src/renderer/components/history/` (`SnapshotActionsMenu.tsx`, `SnapshotItemsView.tsx`, `SnapshotCompareView.tsx`, `SnapshotValuePrimitives.tsx`, `SnapshotRevertDialogBody.tsx`, `SnapshotRowExtras.tsx`, `SnapshotPanelChrome.tsx`, `HistoryOperationsLogsPanels.tsx`, `snapshot-helpers.ts` e `index.ts`), mantendo cada módulo entre 31 e 120 linhas e sem alterar comportamento, textos, IPC ou testes da v2.0.3.
  - Suíte completa validada em **10 execuções consecutivas** sem falhas (**304 testes em 72 suítes**).

## [2.0.3] - 2026-12-14

### Corrigido
- **Etapa 4 — Ajustes da lista de snapshots e estabilização do teste de layout** (`src/renderer/lib/snapshot-list.ts`, `src/renderer/pages/{HistoryPage,OptimizationsPage}.tsx`, `tests/layout-alignment-etapa1-v201.test.ts`, `tests/history-inline-etapa1-v203.test.ts`, `tests/snapshot-list-etapa4-v203.test.ts`):
  - Corrigida a montagem do rótulo de perfil em `OptimizationsPage.tsx` com `pluralPt` e criada normalização somente na exibição (`formatSnapshotDisplayTitle`) para rótulos legados sem alterar o payload protegido por SHA-256.
  - Substituída a contagem `"1/3 revertidas"` em `mono-num` por frases naturais em fonte normal com `tabular-nums` (*"Nenhuma revertida"*, *"1 de 3 revertida"*, *"Todas revertidas"*), selo *"SHA-256 OK"* por *"Íntegro"* (com hash completo no `title`), e linha de metadados limpa exibindo apenas a data (ID e SHA-256 completos movidos para o menu **Mais ações** e detalhe expansível).
  - Compactadas as ações por linha com menu acessível por teclado **Mais ações** (*Comparar atual*, *Exportar (.json)*, *Copiar ID*, *Copiar SHA-256*), mantendo o botão principal (giz) apenas na linha aberta.
  - Adicionados agrupamento cronológico por dia (*Hoje*, *Ontem*, data), paginação inicial de 10 snapshots com **Mostrar mais** e filtro **Somente com itens ativos**.
  - Estabilizado `tests/layout-alignment-etapa1-v201.test.ts`: substituído `setTimeout` fixo por espera baseada em condição (`h1`, `[role="tablist"]` e `main section` com dimensões > 0), validação de atualidade de `out/renderer` frente a `src/renderer` e `it.skipIf` explícito; validado em 5 execuções seguidas da suíte completa (**304 testes em 72 suítes**).
- **Etapa 3 — `ConfirmDialog` acessível e confirmação obrigatória antes de restaurar lote ou item** (`src/renderer/components/ui/{ConfirmDialog,Button,index}.tsx`, `src/renderer/pages/HistoryPage.tsx`, `tests/confirm-revert-etapa3-v203.test.ts`):
  - Criado componente `ConfirmDialog` em `components/ui/` com `role="alertdialog"`, `aria-modal="true"`, foco inicial em **"Cancelar"**, fechamento por `Escape`, focus trap (`Tab`/`Shift+Tab`) e restauração de foco ao fechar.
  - Removida toda invocação direta de `backup.revert({ confirmed: true })`: tanto **Restaurar lote** quanto **Reverter item** / **Restaurar original** agora executam `backup.compare` previamente e abrem o diálogo listando otimizações a desfazer, itens já revertidos, aviso de reinício do Explorer/PC e aviso destacado quando houver valores alterados por outro programa que serão sobrescritos.
  - Substituído o botão desabilitado sem explicação por rótulos claros (**"Tudo revertido"** e **"Integridade inválida: restauração bloqueada"**).
  - Exibido o resultado da reversão na própria linha do snapshot (além do aviso geral), com botão **"Reiniciar Windows Explorer"** quando algum item revertido exigir reinício do Explorer.
  - Adicionada suíte `tests/confirm-revert-etapa3-v203.test.ts` (**300 testes em 71 suítes**).
- **Etapa 2 — Conteúdo agrupado em "Itens" e "Comparação", formatação legível e comparação ciente de reversão** (`src/shared/lib/registry-format.ts`, `src/shared/types/backup.ts`, `src/core/backup/backup-service.ts`, `src/renderer/components/SnapshotDetailPanels.tsx`, `src/renderer/pages/HistoryPage.tsx`, `tests/snapshot-compare-etapa2-v203.test.ts`):
  - Criado `src/shared/lib/registry-format.ts` com formatação legível para valor padrão (`(Padrão)` no lugar de `\` no fim da chave), string vazia (`(vazio)`), chave/valor ausente (`Não existe`), `REG_DWORD` em decimal e hexadecimal (`0 (0x0)`), truncamento de textos longos com `title` + botão **Copiar** e resumo pt-BR sem contagens zeradas (`formatComparisonSummaryPt`).
  - Atualizado `BackupService.compareWithCurrent` para distinguir itens já revertidos: `reverted-matches-original` (*"Revertida, valor original"*) como estado esperado e `reverted-reapplied` (*"Reaplicada depois da reversão"*) como divergência, preservando `readErrorDetail` em erros de leitura.
  - Reescrita a visão **Itens** agrupada por otimização com `RiskMeter`, selo *"Ativa"* / *"Revertida em DD/MM/AAAA às HH:MM"*, tabela **Chave / Antes / Aplicado** e botão **Copiar ID**.
  - Reescrita a visão **Comparação** agrupada por otimização com resumo pt-BR no topo, colunas **Antes / Aplicado / Agora / Estado** (badges semânticos) e ação **Restaurar original** exibida apenas para os itens com diferença.
  - Adicionada suíte `tests/snapshot-compare-etapa2-v203.test.ts` (**298 testes em 70 suítes**).
- **Etapa 1 — Expansão inline de "Ver itens" e "Comparar atual" na própria linha do snapshot** (`src/renderer/pages/HistoryPage.tsx`, `tests/history-inline-etapa1-v203.test.ts`):
  - Substituídos os dois painéis soltos abaixo da lista de snapshots por uma área expansível única dentro da própria linha do snapshot clicado (com destaque `--bg-elevated`, `aria-expanded`, `aria-controls` e rolagem `scrollIntoView({ block: 'nearest' })` respeitando movimento reduzido).
  - Unificadas as visões **"Itens"** e **"Comparação com o estado atual"** via `SegmentedControl` dentro da área expandida, garantindo apenas um snapshot aberto por vez e eliminando a renderização simultânea dos dois painéis.
  - Adicionado tratamento de erro com `try/catch` em `backup.get` e `backup.compare`, estado de carregamento com `aria-busy` e *"Lendo o Registro…"*, botão **"Tentar de novo"** dentro da área expandida e proteção contra cliques repetidos/respostas fora de ordem (`requestSeqRef` + `activeSnapshotRef`).
  - Após reverter um item ou o lote, a área aberta recarrega tanto os itens quanto a comparação (quando ativa/carregada).
  - Adicionada suíte `tests/history-inline-etapa1-v203.test.ts` com 17 snapshots (**295 testes em 69 suítes**).

## [2.0.2] - 2026-12-14

### Corrigido
- **Etapa 3 — Relatório de execução, helper de plural pt-BR e estado real na revisão da simulação** (`src/shared/lib/plural-pt.ts`, `src/shared/types/{optimization,backup}.ts`, `src/core/optimization-engine/engine.ts`, `src/main/ipc/register.ts`, `src/renderer/lib/optimization-report.ts`, `src/renderer/pages/{OptimizationsPage,HistoryPage,CleanupPage}.tsx`, `src/renderer/components/deep-clean/DeepClean*.tsx`, `tests/execution-report-etapa3-v202.test.ts`):
  - Corrigido o tom do painel de resultado em `OptimizationsPage`: verde (`--ok`) apenas em sucesso total, aviso (`--risk-moderate`) em sucesso parcial com reversão/erro, e erro (`--danger`) quando nenhum item foi aplicado.
  - Removido o código interno `"rolled-back"` da lista de problemas, substituído por mensagem e orientação em português claro (*"desfeita automaticamente. A conferência depois de gravar não encontrou o valor esperado."*) com bloco expansível **"Ver detalhes técnicos"** exibindo chave, valor esperado e valor lido.
  - Criado helper de plural pt-BR (`src/shared/lib/plural-pt.ts`) que omite contagens zeradas (ex.: *"2 aplicadas e 1 desfeita por falha."*) e elimina construções com `(s)` / `(ões)` / `(is)` / `(ns)` em Otimizações, Histórico, Limpeza/Deep Clean e resumos do IPC (`register.ts`).
  - Corrigido o selo de estado na **"Revisão da simulação"** (`OptimizationsPage.tsx`): agora reflete `currentState` lido do sistema (e exibe *"Não detectada"* quando a leitura falha ou está indisponível), em vez de exibir *"Aplicada"* para itens elegíveis com `willApply: true`.
  - Garantida a exibição do botão **"Reiniciar Windows Explorer"** somente quando pelo menos um item efetivamente aplicado (`status === 'applied'`) exige reinício do Explorer.
  - Adicionada suíte `tests/execution-report-etapa3-v202.test.ts` (**293 testes em 68 suítes**) e capturas dos três estados (sucesso total, sucesso parcial e falha total).
- **Etapa 2 — Página de código OEM real, auditoria de binários de console e remoção de comparações com texto traduzido** (`src/core/security/{console-encoding,exec,verified-staging}.ts`, `src/core/optimization-engine/registry-writer.ts`, `src/core/network/network-service.ts`, `src/core/tools/{tools-service,maintenance-service}.ts`, `src/core/deep-clean/{volume-provider,windows-official-actions}.ts`, `src/core/drivers-center/drivers-center-service.ts`, `src/core/processes/process-manager.ts`, `src/core/services/service-manager.ts`, `src/core/gaming/gaming-service.ts`, `src/core/windows-mgmt/{apps-manager,startup-manager,essentials-installer}.ts`, `tests/console-encoding-etapa2-v202.test.ts`):
  - Implementada detecção em cache da página de código OEM ativa do Windows via `HKLM\SYSTEM\CurrentControlSet\Control\Nls\CodePage\OEMCP` (`getActiveOemCodePage`), substituindo o CP850 fixo em `exec.ts`.
  - Adicionadas tabelas próprias para **CP437**, **CP850** e **CP852**, decodificação via `TextDecoder` nativo para páginas suportadas (**866**, **1252**, **65001**, entre outras), detecção automática de UTF-16LE (`sfc.exe`) e fallback explícito para **CP437** com aviso no log para páginas desconhecidas (nunca UTF-8 silencioso).
  - Auditadas todas as chamadas `runBinary`: binários de console (`reg`, `powercfg`, `taskkill`, `sc`, `pnputil`, `ipconfig`, `fsutil`, `dism`, `sfc`, `chkdsk`, `ping`, `icacls`) padronizados com `encoding: 'oem'`; todos os comandos inline `powershell` agora forçam `[Console]::OutputEncoding = [Text.Encoding]::UTF8` com `encoding: 'utf8'`.
  - Eliminadas todas as comparações contra mensagens traduzidas do Windows: `registry-writer.ts` agora verifica existência previamente via `reg query` (código de saída), `parsePingOutput` identifica respostas estruturalmente por `TTL=` + `[=<]Nms`, e `pnputil`/`dism`/`sfc`/`chkdsk`/`Checkpoint-Computer` decidem por códigos de saída/HRESULT.
  - Adicionado `sanitizeConsoleOutput` para remover caracteres de controle e limitar o tamanho de `stderr`/`stdout` antes de exibir ao usuário.
  - Adicionada suíte `tests/console-encoding-etapa2-v202.test.ts` (**287 testes em 67 suítes**).
- **Etapa 1 — Leitor de Registro independente do idioma e decodificação OEM CP850** (`src/core/optimization-engine/registry-reader.ts`, `src/core/optimization-engine/registry-writer.ts`, `src/core/windows-mgmt/startup-manager.ts`, `tests/registry-reader-etapa1-v202.test.ts`):
  - Adicionado `encoding: 'oem'` em todas as chamadas de `reg.exe` em `registry-reader.ts`, `registry-writer.ts` e `startup-manager.ts`, evitando corrupção do byte `0xC6` (`ã`) em Windows pt-BR (CP850) que causava falha na verificação pós-aplicação e rollback indevido de *"Restaurar menu de contexto clássico no Windows 11"*.
  - Removida a dependência de rótulos traduzidos (`Default|Padrão`) em `parseRegQueryOutput`: o valor padrão (`''`) agora é reconhecido estruturalmente por `^\s+\([^)]+\)\s+(REG_[A-Z_]+)(?:\s+(.*))?$`, funcionando em qualquer idioma do Windows.
  - Tratado o valor padrão não definido (`(valor não definido)`, `(value not set)`, `(Wert nicht festgelegt)` etc. em `REG_SZ` na consulta `/ve`) como `{ exists: false, type: null, value: null }`.
  - Adicionada suíte `tests/registry-reader-etapa1-v202.test.ts` com fixtures reais em `Buffer` (CP850, CP437, alemão e UTF-8 65001) e fluxo completo aplicar/verificar/reverter no `OptimizationEngine` (**280 testes em 66 suítes**).

## [2.0.1] - 2026-12-13

### Corrigido
- **Etapa 5 — Varredura global das demais telas (filtros `SegmentedControl`, carregamento neutro, cards aninhados e `mono-num`)** (`src/renderer/pages/{UpdatesDriversTab,SupportBundleTab,OverviewPage,GamingPage,SettingsPage,HardwarePages,BenchmarksPage}.tsx`, `src/renderer/components/deep-clean/DeepCleanSecondaryPanels.tsx`, `src/renderer/components/StorageAnalyzerTab.tsx`):
  - Substituídos todos os `Tabs variant="inline"` restantes em `UpdatesDriversTab` e `SupportBundleTab` (e o seletor de intervalo em `OverviewPage`) por `SegmentedControl`, eliminando o último uso de `Tabs` dentro de barras de filtro.
  - Corrigido o resumo de `UpdatesDriversTab` durante o carregamento para usar blocos neutros com `aria-busy` e aplicar cor de risco somente quando `> 0`, além de exibir *"Atualizando…"* no botão de consulta.
  - Removidos cards aninhados (`bg-[var(--bg-elevated)] border`) dentro de `Panel` em `GamingPage` (telemetria ao vivo), `SettingsPage` (metadados do app), `HardwarePages` (`GpuPage` `InfoTile`), `DeepCleanSecondaryPanels`, `StorageAnalyzerTab` e `BenchmarksPage`, substituindo `mono-num` por `tabular-nums` em tamanhos, contagens e pontuações.
- **Etapa 4 — Ajustes da tela Diagnóstico (`SegmentedControl`, carregamento neutro e barra de filtros alinhada)** (`src/renderer/components/ui/{SegmentedControl,Button,Select,TextField,index}.tsx`, `src/renderer/layouts/AppShell.tsx`, `src/renderer/pages/DiagnosticsPage.tsx`, `tests/diagnostics-etapa4-v201.test.ts`):
  - Criado componente `SegmentedControl` (`role="radiogroup"`, `role="radio"`, `aria-checked`, navegação por setas/Home/End, altura `32 px`, contadores em texto normal sem parênteses) e adotado nos seletores **Período** e **Exibição** em `DiagnosticsPage`, deixando `Tabs` exclusivamente para seções.
  - Movido o aviso de modo somente leitura para a `description` do `PageHeader` (*"Só leitura: nada é alterado no Windows."*) e reescrito o aviso epistemológico sem rótulo em negrito com dois-pontos.
  - Corrigido o resumo durante o carregamento para exibir blocos neutros com `aria-busy` sem cor de risco, aplicando vermelho/âmbar apenas após o carregamento e quando o valor for maior que zero (`0` permanece neutro).
  - Padronizada altura de `32 px` e alinhamento pela base (`items-end`) em toda a barra de filtros, botão **Atualizar** exibindo *"Atualizando…"* legível com spinner, e estado de carregamento da lista diferenciado do `EmptyState` (*"Nenhum evento nos últimos 14 dias"* + *"Ampliar para 30 dias"*).
  - Adicionada suíte `tests/diagnostics-etapa4-v201.test.ts` (**276 testes em 65 suítes**).
- **Etapa 3 — Dados e layout da tela Processador (plano de energia Unicode/CP850, núcleos/threads, frequência, zona térmica, grade de núcleos e Detalhes)** (`src/core/security/console-encoding.ts`, `src/core/security/exec.ts`, `src/core/hardware/collector.ts`, `src/core/gaming/gaming-service.ts`, `src/core/system-monitor/monitor.ts`, `scripts/powershell/{hardware-info,games-detect,perf-sampler}.ps1`, `src/renderer/pages/{HardwarePages,OverviewPage,DiagnosticsPage}.tsx`, `src/renderer/layouts/AppShell.tsx`, `tests/cpu-data-etapa3-v201.test.ts`):
  - Plano de energia ativo e lista de planos passaram a ser lidos em Unicode via `Win32_PowerPlan` (`root\cimv2\power`), com decodificador OEM CP850 (`decodeOemConsoleBuffer`) no fallback `powercfg` para eliminar acentos quebrados como `"Desempenho M◆ximo"`.
  - Corrigida a coleta de núcleos/threads em `hardware-info.ps1` com `@(Get-Cim 'Win32_Processor')`, fallback para `NumberOfEnabledCore` e `GetLogicalProcessorInformationEx`, exibindo `"6 núcleos, 12 threads"` (ou apenas threads quando só elas existirem).
  - Corrigida a legenda de frequência para `"Nominal ..."` e `"Máxima observada ..."` (sem rotular `MaxClockSpeed` do WMI como máxima quando superada por boost).
  - Removida a zona térmica ACPI do card do plano de energia; leituras fora de `20 °C–110 °C` são ocultadas como não confiáveis e leituras válidas aparecem com a nota *"Sensor da placa-mãe, não é a temperatura do processador"*.
  - Grade de núcleos passou a escolher divisor do total (`12 → 6` colunas, sem linha incompleta) em layout compacto sem borda interna, barra acima de 85% usando `--risk-moderate`, seção `Detalhes` convertida para `Panel` + `List` com *"Virtualização no firmware"*, e removidos separadores `"•"` em `CpuPage`, `AppShell` e `DiagnosticsPage`.
  - Adicionada suíte `tests/cpu-data-etapa3-v201.test.ts` (**273 testes em 64 suítes**).
- **Etapa 2 — Tipografia (`.cs-display` vs `mono-num`), formato numérico pt-BR e tratamento de valores indisponíveis** (`src/renderer/lib/format.ts`, `src/renderer/pages/{HardwarePages,OverviewPage,GamingPage,NetworkPage,PowerPage,BenchmarksPage,DiagnosticsPage,UpdatesDriversTab,SettingsPage,ToolsPage}.tsx`, `src/renderer/components/{TelemetryChart,Sidebar,StorageAnalyzerTab,SystemMaintenanceTab}.tsx`, `src/renderer/components/deep-clean/DeepCleanSecondaryPanels.tsx`, `tests/typography-format-etapa2-v201.test.ts`):
  - Removidas todas as 9 combinações simultâneas de `cs-display` + `mono-num` (onde `.mono-num` sobrescrevia Bahnschrift), separando `mono-num` exclusivamente para identificadores técnicos (caminhos, comandos, IDs de evento, GUIDs, hashes e códigos) e aplicando `tabular-nums` em texto normal para telemetria, contagens, datas, tamanhos e nomes de produto.
  - Reescritas `formatPercent`, `formatFreqMHz`, `formatBytes`, `formatBytesPerSec` e `formatTempC` (mais novas `formatDecimal` e `formatDurationSec`) com `Intl.NumberFormat('pt-BR')` (`25,5%`, `4,21 GHz`, `3,0 MB`, `16,9 °C`), eliminando todos os `toFixed()` visíveis do renderer.
  - Padronizado o tratamento de `Não disponível` nos números grandes: exibe travessão (`—`) no número principal em `.cs-display` e `"Não disponível"` na linha de detalhe em `--text-muted`.
  - Adicionada suíte `tests/typography-format-etapa2-v201.test.ts` (**268 testes em 63 suítes**).
- **Etapa 1 — Contêiner único de página, abas de seção alinhadas e espaçamento vertical padronizado** (`src/renderer/layouts/AppShell.tsx`, `src/renderer/components/ui/Tabs.tsx`, `src/renderer/styles/index.css`, `src/renderer/App.tsx`, `src/renderer/pages/*`, `src/renderer/components/DebloatInventoryView.tsx`, `tests/layout-alignment-etapa1-v201.test.ts`):
  - Criado contêiner único `mx-auto w-full max-w-[1440px]` no `AppShell` envolvendo nome do PC, `PageHeader` e `children`, com preenchimento simétrico (`24 px` >= `1100 px`, `20 px` abaixo de `1100 px`), removendo `max-w-[1440px] mx-auto` de todas as 18 demais telas/componentes (e `max-w-[1000px] mx-auto` de `SettingsPage.tsx`).
  - Corrigido o desalinhamento de `96,5 px` das abas de `Hardware` em janelas largas (`1920×1080`) e padronizada a largura total da linha de `Tabs` de primeiro nível (idêntica à divisória do `PageHeader`), com rolagem horizontal em linha única (`whitespace-nowrap`, `overflow-x-auto`) e `scrollIntoView` automático ao trocar de aba.
  - Padronizados os tokens de espaçamento vertical `--space-header-to-tabs: 16px`, `--space-tabs-to-content: 16px` e `--space-panel-gap: 20px`, eliminando `space-y` somados entre `AppShell`, hub e páginas.
  - Adicionada suíte `tests/layout-alignment-etapa1-v201.test.ts` validando `getBoundingClientRect().left` e simetria de margens em `1000×680` e `1920×1080` (**262 testes em 62 suítes**).

## [2.0.0] - 2026-12-13

### Alterado
- **Redesenho da interface — Etapa 5 (Avaliação do material Mica no Windows 11 e sincronização da barra de título)** (`src/main/windows/main-window.ts`, `src/main/main.ts`, `docs/PROJECT-STATUS.md`):
  - Avaliado `backgroundMaterial: 'mica'` no `BrowserWindow` quanto a compatibilidade com Windows 11 (build >= 22000), transparência do sistema (`EnableTransparency`), barra de título, `backgroundColor` inicial, CSP e modo de alto contraste.
  - **Decisão registrada**: manter o fundo sólido `--bg-base` / `--bg-surface` na `v2.0.0` (sem ativar `backgroundMaterial: 'mica'`), preservando ausência de flash inicial, contraste WCAG AA previsível em Windows 10/11/RDP/Alto Contraste e zero overhead de compositor.
  - Adicionada sincronização de `nativeTheme.themeSource` com `settings.theme` (`syncNativeThemeSource`) na inicialização e ao trocar de tema, garantindo que a barra de título nativa acompanhe o modo escuro, claro ou sistema.
- **Redesenho da interface — Etapa 4, Lote 4 (Monitorar e restante) + Limpeza final da Etapa 4** (`src/renderer/pages/{HardwarePages,NetworkPage,ManagementPages,BenchmarksPage,HistoryPage,SettingsPage,UnavailablePage,DiagnosticsPage,ProtectionsTab,SupportBundleTab,AlertsTab,UpdatesDriversTab}.tsx`, `src/renderer/components/{GpuDriversTab,ErrorBoundary}.tsx`, `src/renderer/styles/index.css`, `tests/monitor-etapa4-lote4.test.ts`, `tests/ui-components-etapa2.test.ts`):
  - Migrados todos os 14 arquivos restantes (**Hardware** CPU/GPU/RAM/Armazenamento + Drivers de vídeo, **Rede e internet**, **Processos**, **Benchmarks**, **Histórico e restauração**, **Configurações**, **Diagnóstico** e suas 6 abas, **UnavailablePage** e **ErrorBoundary**) para `Panel`, `List`/`ListRow`, `Tabs`, `Button`, `TextField`, `Select`, `Checkbox`, `Switch`, `EmptyState` e `Toast`.
  - Corrigidos fallbacks antigos `'0.1.0'` em `SettingsPage.tsx` e `UnavailablePage.tsx` e padronizadas as mensagens de erro sem expor exceções brutas.
  - **Limpeza final da Etapa 4**: removidos `src/renderer/components/MetricCard.tsx`, `src/renderer/components/StatusBadge.tsx` e as classes legadas `.card` e `.card-elevated` de `src/renderer/styles/index.css`.
  - Adicionada suíte `tests/monitor-etapa4-lote4.test.ts` com validação global em todo `src/renderer/` (**259 testes em 61 suítes**).
- **Redesenho da interface — Etapa 4, Lote 3 (Limpar e manter: Limpeza/Deep Clean, Debloat, Aplicativos, Drivers e Ferramentas)** (`src/renderer/pages/{CleanupPage,AppsPage,DriversPage,ToolsPage,ManagementPages}.tsx`, `src/renderer/components/{DeepCleanPreviewTab,StorageAnalyzerTab,DebloatInventoryView,EssentialsInstallerTab,AppsUpdaterTab,AppListItemCard,SystemMaintenanceTab}.tsx`, `src/renderer/components/deep-clean/*`, `src/renderer/components/drivers/*`, `src/renderer/App.tsx`, `tests/maintain-etapa4-lote3.test.ts`):
  - Migrados todos os 18 arquivos do grupo **Limpar e manter** para `Panel`, `List`/`ListRow`, `Tabs`, `Button`, `TextField`, `Select`, `Checkbox`, `RiskMeter`, `EmptyState` e `Toast`, mantendo integralmente lógica, IPC e confirmações de segurança (Deep Clean plano imutável, Quarentena, risco elevado, Debloat, Drivers backup Original e Manutenção do sistema).
  - Extraídas `CleanupPage.tsx` e `AppsPage.tsx` de `ManagementPages.tsx` (mantendo re-exportações) e adicionada suíte de aceite `tests/maintain-etapa4-lote3.test.ts` (**256 testes em 60 suítes**).
- **Redesenho da interface — Etapa 4, Lote 2 (Otimizar: Otimizações, Gaming, Energia, Privacidade, Serviços e Inicialização)** (`src/renderer/pages/OptimizationsPage.tsx`, `src/renderer/pages/GamingPage.tsx`, `src/renderer/pages/PowerPage.tsx`, `src/renderer/pages/ServicesPage.tsx`, `src/renderer/pages/StartupPage.tsx`, `src/renderer/pages/ManagementPages.tsx`, `src/renderer/App.tsx`, `tests/optimize-etapa4-lote2.test.ts`):
  - Migradas todas as telas do grupo **Otimizar** para `Panel`, `List`/`ListRow`, `Button`, `TextField`, `Select`, `Checkbox`, `Switch`, `EmptyState` e `Toast`, eliminando `MetricCard`, `StatusBadge` legado, `className="card"`, `<button>` cru, `style={{}}` com cor, `uppercase` e `"com sucesso"`.
  - Perfis predefinidos de otimização convertidos de grade de cards para **lista selecionável** (`List`/`ListRow` com estado `selected`).
  - Toda linha que modifica o sistema em **Otimizações**, **Privacidade**, **Gaming** (planos de energia e perfis de jogo), **Serviços** e **Inicialização** passa a exibir `RiskMeter`, `ChangeNote` e `StateBadge` alinhados na mesma posição, preservando integralmente lógica, IPC e textos de confirmação de segurança.
  - Extraídas `ServicesPage.tsx` e `StartupPage.tsx` de `ManagementPages.tsx` (mantendo re-exportações) e adicionada suíte de aceite `tests/optimize-etapa4-lote2.test.ts` (**254 testes em 59 suítes**).
- **Redesenho da interface — Etapa 4, Lote 1 (Visão geral: faixa de telemetria e otimizações aplicadas)** (`src/renderer/pages/OverviewPage.tsx`, `src/renderer/components/TelemetryChart.tsx`, `tests/overview-etapa4-lote1.test.ts`):
  - Substituídos os quatro `MetricCard` com barra de progresso por uma **faixa de telemetria única** dentro de `Panel` dividido em 4 colunas (`Processador`, `Memória`, `Placa de vídeo`, `Rede`) com rótulo de `11,5 px`, número em `.cs-display` de `30 px` + unidade em `--text-secondary`, minigráfico SVG de `18 px` em `--text-primary` e linha de detalhe.
  - Migrados `TelemetryChart`, linha secundária de indicadores, especificações, monitores e volumes para `Panel`, `List`/`ListRow` e `Button`, com cores de série vindas de tokens CSS e sem `className="card"`, `<button>` cru, `style={{}}` com cor ou `uppercase`.
  - Adicionada seção **Otimizações aplicadas** em `List` com `RiskMeter` e `StateBadge`, estado vazio convidando à ação e botão principal **Criar ponto de restauração** (`Button variant="primary"`), além de testes de aceite do Lote 1 (**251 testes em 58 suítes**).
- **Redesenho da interface — Etapa 3 (Estrutura de janela nativa, navegação por intenção e hub Hardware)** (`src/renderer/layouts/AppShell.tsx`, `src/renderer/components/Sidebar.tsx`, `src/renderer/lib/navigation.ts`, `src/renderer/pages/HardwareHubPage.tsx`, `src/renderer/App.tsx`, `src/renderer/styles/index.css`, `tests/integration.test.ts`, `tests/navigation-etapa3.test.ts`):
  - Reestruturada a janela sem moldura externa nem painéis flutuantes: barra lateral rente à borda esquerda sobre `--bg-base` separada por linha de 1 px e conteúdo principal sobre `--bg-surface`, removendo a barra superior de 56 px em favor de `PageHeader` com linha discreta de nome do PC e versão do Windows.
  - Botões de atualizar inventário e alternar tema movidos para o rodapé da barra lateral; item ativo marcado com `--bg-elevated` e barra esquerda de 2 px em `--text-primary` (sem colorir o ícone); títulos de grupo sem caixa alta e subtítulo *"Central do Windows"* e comentário *"versão 0.1.0"* removidos.
  - Navegação reorganizada por intenção: **Visão geral** (topo), **Monitorar** (`Hardware`, `Rede e internet`, `Processos`, `Diagnóstico`, `Benchmarks`), **Otimizar** (`Otimizações`, `Gaming`, `Energia`, `Privacidade`, `Serviços`, `Inicialização`), **Limpar e manter** (`Limpeza`, `Debloat`, `Aplicativos`, `Drivers`, `Ferramentas`) e rodapé fixo (`Restauração` mantendo título da página *"Histórico e restauração"*, `Configurações`).
  - Unificadas as telas `Processador`, `Placa de vídeo`, `Memória RAM` e `Armazenamento` em `HardwareHubPage.tsx` com `Tabs`, preservando todas as rotas legadas (`cpu`, `gpu`, `memory`, `storage`) e expandindo automaticamente o grupo da rota ativa.
  - Adicionado auto-recolhimento da barra lateral abaixo de `1100 px` sem sobrescrever `settings.sidebarCollapsed`, garantindo operação em `1000×680` sem rolagem horizontal, além de testes dedicados cobrindo rotas legadas, bandeja (tray) e ordem visual de Tab (**249 testes em 57 suítes**).
- **Redesenho da interface — Etapa 2 (Biblioteca de componentes base e medidor de risco)** (`src/renderer/components/ui/*`, `src/renderer/components/StatusBadge.tsx`, `vitest.config.mts`, `tsconfig.node.json`, `tests/ui-components-etapa2.test.ts`):
  - Criada biblioteca de componentes base sem dependências externas em `src/renderer/components/ui/` lendo exclusivamente tokens CSS: `Button` (`primary` giz, `secondary`, `ghost`, `danger`, `aria-busy`, `disabledReason`), `TextField`, `Select`, `Checkbox`, `Switch`, `Tabs` (`tablist`, setas/Home/End, `aria-selected`), `RiskMeter` (4 barras de 4×12 px com rótulo textual e `aria-label`), `ChangeNote`, `StateBadge` (removendo o rótulo antigo "Padrão / Não aplicada"), `PageHeader`, `List`/`ListRow`, `Panel`, `EmptyState` e `Toast`.
  - Mantida camada de compatibilidade em `src/renderer/components/StatusBadge.tsx` (`RiskBadge` → `RiskMeter` e `OptimizationStateBadge` → `StateBadge`) até o encerramento da Etapa 4.
  - Adicionada suíte `tests/ui-components-etapa2.test.ts` cobrindo renderização, papéis ARIA, rótulos, navegação por teclado, foco visível e todos os níveis/estados de `RiskMeter` e `StateBadge` (**243 testes em 56 suítes**).
- **Redesenho da interface — Etapa 1 (Tokens de design, contraste WCAG AA, migração de acento e correções de tema/versão)** (`src/renderer/styles/index.css`, `src/renderer/components/StatusBadge.tsx`, `src/renderer/components/MetricCard.tsx`, `src/renderer/layouts/AppShell.tsx`, `src/renderer/components/Sidebar.tsx`, `src/renderer/App.tsx`, `src/shared/constants/app.ts`, `src/core/storage/settings.ts`, `src/main/windows/main-window.ts`, `src/main/main.ts`, `tests/design-tokens-etapa1.test.ts` e 29 arquivos do renderer):
  - Reescritos os tokens em `src/renderer/styles/index.css` com fundos grafite neutros no escuro (`#1E1F21` / `#26272A` / `#2F3033`), tema claro com superfícies `#F3F3F2` / `#FFFFFF` / `#EAEAE8`, botão principal "giz" (`--fill-primary` / `--on-primary`), acento azul de interação (`#6EA8FE` no escuro / `#1D5FCC` no claro) e cores de risco reservadas (`--risk-safe`, `--risk-moderate`, `--risk-advanced`, `--risk-experimental`) com fundos de selos via `color-mix()`.
  - Criada a classe utilitária `.cs-display` (Bahnschrift condensada / Segoe UI Variable Display) para títulos e números de telemetria, definida escala tipográfica fixa (`11`, `12,5`, `14`, `17`, `22` e `30 px`), raios (`--radius-control: 4px`, `--radius-container: 8px`) e removida `--sidebar-shadow`.
  - Substituídos 100% dos hex fixos (79 ocorrências), `rgba()` fixos e fontes abaixo de 11 px (73 ocorrências) em todos os `.tsx` do renderer por tokens CSS.
  - Removidas Verde, Âmbar e Vermelho da paleta `ACCENT_PALETTE` (colisão com risco), alterado o padrão para `#6EA8FE` e adicionada migração automática em `SettingsStore` (`#2dd4bf` e cores removidas migram para `#6EA8FE` preservando outras escolhas do usuário).
  - Corrigidos os bugs de fallback de versão `'1.3.4'` em `AppShell.tsx` (nenhum número é exibido antes do `appInfo`) e de `backgroundColor` fixo `#0b0e14` em `main-window.ts` (agora acompanha o tema salvo/sistema sem flash de cor).
  - Adicionado teste automatizado de contraste WCAG AA (>= 4,5:1) para todos os tokens nos dois temas e validação estática de zero hex/rgba/fontes `<11px` (**236 testes em 55 suítes**).

## [1.9.0] - 2026-12-13

### Alterado
- **Refatoração estrutural dos 6 maiores arquivos — Etapa 5 (Sem alteração de comportamento, IPC ou migrações)** (`src/main/ipc/register.ts`, `src/optimizations/catalog.ts`, `src/core/storage/database.ts`, `src/core/deep-clean/session-controller.ts`, `src/renderer/pages/DriversPage.tsx`, `src/renderer/components/DeepCleanPreviewTab.tsx`):
  - `src/main/ipc/register.ts` (916 → 389 linhas) dividido com `src/main/ipc/handlers/{types,dialogs,subscriptions}.ts`, mantendo todos os 135 canais `IPC_INVOKE` e schemas Zod idênticos.
  - `src/optimizations/catalog.ts` (1.461 → 22 linhas) dividido por categoria em `src/optimizations/categories/{visual-desktop,privacy-suggestions-search,gaming-power-background,system-explorer}.ts`.
  - `src/core/storage/database.ts` (1.272 → 292 linhas) dividido em `src/core/storage/migrations.ts` (ordem v1..v9 preservada) e `src/core/storage/repositories/{diagnostics-repo,gaming-drivers-repo,deep-clean-repo}.ts`.
  - `src/core/deep-clean/session-controller.ts` (1.223 → 397 linhas) dividido em `session-types.ts`, `session-plan-runner.ts` e `session-scan-runner.ts`.
  - `src/renderer/pages/DriversPage.tsx` (1.050 → 554 linhas) dividido em `src/renderer/components/drivers/{drivers-ui-constants,DriversBackupsPanel,DriversQueuePanel,DriverDeviceCard}.tsx`.
  - `src/renderer/components/DeepCleanPreviewTab.tsx` (1.721 → 606 linhas) dividido em `src/renderer/components/deep-clean/{deep-clean-ui-constants,useDeepCleanVolumes,DeepCleanControlsPanel,DeepCleanSecondaryPanels,DeepCleanPlanReviewPanel,DeepCleanCandidatesPanel}.tsx`.
  - Nenhum teste foi alterado; todos os **233 testes em 54 suítes**, `typecheck` e `build` passaram.
- **Testes e configuração do Vitest — Etapa 4 (Eliminação do aviso ESM/CJS, ampliação de 5 módulos e cobertura não bloqueante no CI)** (`vitest.config.mts`, `tsconfig.node.json`, `package.json`, `.github/workflows/ci.yml`, `tests/benchmarks-expanded.test.ts`, `tests/gaming-expanded.test.ts`, `tests/network-expanded.test.ts`, `tests/processes-expanded.test.ts`, `tests/services-expanded.test.ts`):
  - Configuração migrada de `vitest.config.ts` para `vitest.config.mts` (usando `fileURLToPath(new URL('.', import.meta.url))`), eliminando o aviso do Vite sobre sintaxe ESM em pacote CommonJS sem alterar o comportamento dos testes.
  - Adicionadas 5 novas suítes ampliando `benchmarks`, `gaming`, `network`, `processes` e `services` com fixtures sanitizadas de saída PowerShell, JSON malformado, saída vazia, `exitCode != 0`, timeout (`ExecError('TIMEOUT')`), validação estrita dos schemas Zod de IPC e mensagens de erro exibidas ao usuário (**233 testes em 54 suítes**).
  - Habilitado `@vitest/coverage-v8` (`npm run test:coverage`, sem introduzir novos alertas no `npm audit`) com passo de relatório de cobertura não bloqueante (`continue-on-error: true`) em `.github/workflows/ci.yml`.
- **Pipeline de pacotes `.inf` — Etapa 3 (Decisão documentada: `assisted-inf` sem ofertas ativas)** (`src/core/drivers-center/motherboard-catalog.ts`, `docs/PROJECT-STATUS.md`):
  - Verificação direta das fontes oficiais em 2026-12-13 confirmou que as páginas oficiais de pacotes `.zip` IT Admin da Intel (`18231`, `16807`, `15084`) e `downloadmirror.intel.com` retornam `HTTP 403` (WAF), a Realtek exige formulário/CAPTCHA com token temporário e não há link direto `.zip` estável verificável nas demais fontes do catálogo.
  - Decisão registrada: o pipeline completo de extração segura `.zip`, verificação `.cat` e confiança WHQL permanece intacto e coberto por testes (`tests/assisted-inf-package-etapa3.test.ts` e `tests/whql-catalog-trust-etapa2.test.ts`), mas a entrega `assisted-inf` segue formalmente **sem ofertas ativas** até que exista fonte oficial direta e estável com SHA-256 fixável.
- **Retenção de backups de drivers — Etapa 2 (Preservação do driver Original e do último backup)** (`src/core/drivers-center/driver-backup-manager.ts`, `src/core/drivers-center/drivers-center-service.ts`, `src/shared/types/drivers-center.ts`, `src/shared/schemas/ipc.ts`, `src/main/ipc/register.ts`, `src/preload/index.ts`, `src/renderer/pages/DriversPage.tsx`, `tests/driver-backup-original-etapa2.test.ts`):
  - Política de retenção atualizada para **sempre preservar o primeiro (Original) e o último (mais recente)** backup de cada dispositivo, aplicando os limites de quantidade (`maxPerDevice`) e idade (`maxAgeDays`) apenas aos backups intermediários e mantendo a proteção contra remoção automática do único ponto de recuperação.
  - Agrupamento por identidade estável do dispositivo (`instanceId`, com `deviceId` como alternativa) e tratamento de backups legados migrados sem data confiável como candidatos a **Original**, com registro da inferência em metadados, log e interface.
  - Painel **Backups persistentes de drivers** na Central de Drivers atualizado com selo **Original** (e **Original (legado)** quando inferido), além de aviso adicional e confirmação explícita (`confirmOriginal: true`, validado no backend/IPC com `ORIGINAL_BACKUP_CONFIRMATION_REQUIRED`) ao remover manualmente o backup Original (**215 testes em 49 suítes**).

### Segurança
- **Cadeia de build e release — Etapa 1 (Pinning por SHA, SLSA Provenance, Dependabot, CodeQL e `npm audit`)** (`.github/workflows/ci.yml`, `.github/workflows/release.yml`, `.github/workflows/codeql.yml`, `.github/dependabot.yml`, `package.json`, `package-lock.json`, `SECURITY.md`, `docs/PROJECT-STATUS.md`, `tests/release-audit.test.ts`):
  - Todas as GitHub Actions nos workflows foram fixadas por hash SHA completo de 40 caracteres com comentário de versão e permissões mínimas (`permissions` no topo e por job).
  - Adicionada atestação de proveniência de build SLSA (`actions/attest-build-provenance`) ao workflow de release para o instalador `.exe` e `SHA256SUMS.txt`, com instruções de verificação via `gh attestation verify` em `SECURITY.md`.
  - Adicionados `.github/dependabot.yml` (monitoramento semanal agrupado para `npm` e `github-actions`) e `.github/workflows/codeql.yml` (análise estática JS/TS em `push`, `pull_request` e cron semanal).
  - Eliminada a vulnerabilidade **high** em `tar` (`<=8.0.1`) via `overrides.tar: "^8.1.8"` em `package.json` sem `--force` e sem rebaixar `electron-builder@^26.18.0`; os 11 alertas moderados remanescentes (`glob`/`minimatch` exclusivos de build em `devDependencies`) foram documentados com plano de acompanhamento em `SECURITY.md`.
  - Documentadas em `docs/PROJECT-STATUS.md` as pendências de decisão exclusiva do mantenedor (assinatura de código, licença do repositório, identidade/assinatura de commits Git e limpeza local de `release/`).
  - Adicionados testes automatizados em `tests/release-audit.test.ts` validando SHA pinning, atestação SLSA, Dependabot, CodeQL e documentação de segurança (**210 testes em 48 suítes**).

## [1.8.3] - 2026-12-13

### Corrigido
- **Validação de Catálogos `.cat` WHQL — Etapa 2 (Modelagem explícita Fabricante vs WHQL e rebaixamento de links Intel 403)** (`src/core/security/authenticode.ts`, `src/core/drivers-center/inf-package.ts`, `src/core/drivers-center/motherboard-catalog.ts`, `src/core/drivers-center/drivers-center-service.ts`, `tests/whql-catalog-trust-etapa2.test.ts`):
  - Evidenciado em teste HTTP direto que os 3 links `downloadmirror.intel.com` do catálogo (`834966`, `834967`, `834968`) retornam `403 Forbidden`; rebaixados para **Consulta manual disponível** (`delivery: 'manual-link'`, `downloadUrl: null`) preservando as páginas oficiais da Intel.
  - Modelados explicitamente os tipos de confiança de assinatura por oferta (`signatureTrustMode`: `'vendor'`, `'whql'`, `'vendor-or-whql'`, padrão estrito `'vendor'`):
    - **Fabricante (`vendor`)**: `Status === 'Valid'` e `O=` exato do fabricante.
    - **WHQL (`whql`)**: `Status === 'Valid'`, `CN=Microsoft Windows Hardware Compatibility Publisher` e `O=Microsoft Corporation` exatos, exigindo evidência do fabricante ligada ao pacote (`expectedSha256` fixado ou diretiva `Provider` do INF resolvida via `[Strings]`). `O=Microsoft Corporation` com qualquer outro `CN` é rejeitado.
  - Tipo de confiança efetivamente aplicado (`appliedTrustType`: `vendor`, `whql` ou `rejected`) registrado no item da fila, log e histórico de operações (**207 testes em 48 suítes**).
- **Proteção do Backup de Drivers — Etapa 1 (Backup persistente fora de `%TEMP%`, migração, retenção e defesa em profundidade na Limpeza)** (`src/core/drivers-center/driver-backup-manager.ts`, `src/core/drivers-center/drivers-center-service.ts`, `src/main/main.ts`, `src/core/deep-clean/catalog.ts`, `src/core/windows-mgmt/cleanup-manager.ts`, `src/renderer/pages/DriversPage.tsx`, `tests/driver-backup-protection-etapa1.test.ts`):
  - Backups de drivers movidos de `%TEMP%\coreshift-drivers-backup` para pasta persistente dentro de `app.getPath('userData')` (`drivers-backup/<runId>/<deviceId-sanitizado>`), fora de todas as raízes do Deep Clean, Limpeza Assistida e Manutenção, com sanitização segura de `deviceId` (tratando `\`, `&` e caracteres inválidos) e preservação do ID original no histórico.
  - Migração automática na primeira execução de backups legados em `%TEMP%\coreshift-drivers-backup` sem sobrescrever pastas já existentes.
  - Política explícita de retenção (máx. 3 por dispositivo / 90 dias) que **nunca** remove automaticamente o único ponto de recuperação de um dispositivo, além de painel **Backups de drivers** na Central de Drivers para abrir a pasta e remover com confirmação (`drivers-center:list-backups`, `drivers-center:open-backup`, `drivers-center:remove-backup`).
  - Defesa em profundidade: exclusões `coreshift-*/**` e `coreshift-*` adicionadas a `core.temp.user`, `core.temp.windows` e `CleanupManager`; `core.temp.user` alinhada com `minAgeHours: 24` para corresponder à proteção de instaladores ativos (<24h) descrita na regra (**204 testes em 47 suítes**).

## [1.8.2] - 2026-12-13

### Alterado
- **Releases e Assinatura Digital — Etapa 4 (Padronização do workflow de release e roteiro de code signing)** (`.github/workflows/release.yml`, `docs/CODE-SIGNING-WINDOWS.md`, `SECURITY.md`, `tests/release-audit.test.ts`):
  - Definido explicitamente `name: CoreShift ${{ github.ref_name }}` no passo de publicação do workflow `release.yml`, evitando divergências de nomenclatura.
  - Mantido `draft: true` com comentário explicando a política de publicação manual após revisão e indicando a alternativa (`draft: false`) ao mantenedor.
  - Documentado em `docs/CODE-SIGNING-WINDOWS.md` (e referenciado em `SECURITY.md`) o caminho completo para assinatura digital do instalador Windows (Azure Trusted Signing / OV-EV em HSM, configuração do `electron-builder` e secrets do GitHub Actions), sem implementar assinatura nesta etapa (**201 testes em 46 suítes**).

### Corrigido
- **Validação de Instaladores de Drivers — Etapa 3 (Correção da entrega `assisted-inf` com extração segura `.zip` e verificação do catálogo `.cat`)** (`src/core/drivers-center/inf-package.ts`, `src/core/drivers-center/drivers-center-service.ts`, `src/core/drivers-center/compatibility-evaluator.ts`, `tests/assisted-inf-package-etapa3.test.ts`):
  - Evidenciado que as 3 ofertas `assisted-inf` do catálogo Intel apontam para pacotes completos `.zip` (antes salvos com extensão `.inf` e verificados diretamente sem extração). Ofertas sem pacote completo `.zip` são rebaixadas para consulta manual (`manual-link`).
  - Criado extrator `.zip` seguro sem shell (`extractZipSafely`) com limites de quantidade de entradas, tamanho total/por arquivo (anti-zip-bomb), comprimento de caminho e bloqueio contra Zip-Slip e symlinks.
  - Parser de diretiva `CatalogFile` / `CatalogFile.NTamd64` / `CatalogFile.NTarm64` / `CatalogFile.NT` na seção `[Version]` do `.inf` (UTF-8 e UTF-16LE com BOM), verificando a assinatura Authenticode no arquivo `.cat` via função compartilhada da Etapa 1 e revalidando SHA-256 antes de chamar `pnputil /add-driver <inf> /install` sem `/force` (**200 testes em 46 suítes**).
- **Validação de Instaladores de Drivers — Etapa 2 (Garantia anti-TOCTOU entre verificação e execução)** (`src/core/security/verified-staging.ts`, `src/core/security/exec.ts`, `src/core/drivers-center/drivers-center-service.ts`, `src/core/gpu-drivers/gpu-drivers-service.ts`, `tests/verified-execution-etapa2.test.ts`):
  - Criado diretório temporário de staging com nome criptograficamente imprevisível por execução e restrição de ACL no Windows via `icacls` (sem shell, usando SIDs `*S-1-5-18` e `*S-1-5-32-544`).
  - Hash SHA-256 em streaming agora é calculado sempre na verificação (mesmo quando o fabricante não publica hash) e vinculado ao item da fila (`verifiedSha256`).
  - Revalidação obrigatória de SHA-256 imediatamente antes de chamar o instalador ou `pnputil`: em caso de divergência, a execução é bloqueada com o motivo **arquivo alterado após a verificação**, registrada no histórico e encaminhada à página oficial.
  - Remoção garantida do diretório temporário de staging em todos os desfechos (sucesso, falha ou cancelamento), preservando a pasta separada de backup do driver anterior (**198 testes em 45 suítes**).
- **Validação de Instaladores de Drivers — Etapa 1 (Publicador exato `O=` na assinatura Authenticode)** (`src/core/security/authenticode.ts`, `scripts/powershell/verify-signature.ps1`, `src/core/gpu-drivers/gpu-drivers-service.ts`, `src/core/drivers-center/drivers-center-service.ts`, `tests/authenticode-signature-etapa1.test.ts`):
  - Eliminada a validação por substring (`signerSubject.includes(...)`) duplicada entre **Drivers de vídeo** e **Placa-mãe e componentes**.
  - Criado parser compartilhado de Distinguished Name (`parseDistinguishedName` / `evaluateAuthenticodeSignature` / `verifyFileAuthenticode`) respeitando valores entre aspas (ex.: `O="Advanced Micro Devices, Inc."`) e vírgulas escapadas (`\,`).
  - Assinatura aceita somente quando `status === 'Valid'` **e** o atributo `O=` (Organization) corresponde exatamente ao publicador esperado (case-insensitive após trim); `CN=` nunca substitui `O=` e Subject ausente/vazio é rejeitado.
  - `verify-signature.ps1` ampliado para devolver também o campo `issuer` (emissor do certificado), com gravação do **thumbprint** e do **emissor** no histórico de operações para todo instalador aceito ou rejeitado (**196 testes em 44 suítes**).

## [1.8.1] - 2026-12-05

### Adicionado
- **Deep Clean — Etapa 4 (Confirmação adicional para riscos Moderado e Avançado)** (`session-controller.ts`, `DeepCleanPreviewTab.tsx`, `deep-clean.ts`, `ipc.ts`, `register.ts`, `preload/index.ts`, `tests/deep-clean-risk-confirm-etapa4.test.ts`):
  - Nova confirmação dedicada **"Deseja realmente prosseguir?"** quando a seleção inclui itens **Moderados** ou **Avançados**, exibindo os grupos de risco separadamente com quantidade, tamanho estimado, regras envolvidas, efeitos esperados, possibilidade de recuperação e lista expansível de arquivos para verificação antes de decidir.
  - Ação inicial **Voltar** (mantendo a seleção editável) e confirmação explícita **Sim, prosseguir com os itens selecionados**, com invalidação automática ao alterar a seleção ou o plano.
  - Vínculo criptográfico no backend via `planDigest` (SHA-256 canônico do identificador e conteúdo do plano): execução moderada ou avançada sem confirmação válida (`confirmedElevatedRisk` + `confirmedPlanDigest`) é rejeitada mesmo via IPC (`ELEVATED_RISK_CONFIRMATION_REQUIRED` / `ELEVATED_RISK_DIGEST_MISMATCH`), mantendo itens protegidos inelegíveis (**192 testes em 43 suítes**).
- **Deep Clean — Etapa 3 (Discos a escanear com identidade de volume e Organizar por)** (`volume-provider.ts`, `candidate-sorter.ts`, `session-controller.ts`, `DeepCleanPreviewTab.tsx`, `ipc-channels.ts`, `ipc.ts`, `register.ts`, `preload/index.ts`, `tests/deep-clean-volumes-sort-etapa3.test.ts`):
  - Novo seletor **Discos a escanear** antes da varredura (`deep-clean:volumes`), exibindo letra, rótulo, capacidade livre/total e selo de sistema, com identidade estável de volume baseada em `VolumeSerialNumber` (independente da letra).
  - Scanner restrito exclusivamente às raízes autorizadas dentro dos volumes selecionados, com aviso explícito quando regras de sistema/perfil pertencem a outro volume e revalidação de volume na execução tratando disco desconectado, inacessível ou **letra reaproveitada** por outro volume.
  - Alterar a seleção de discos após uma varredura invalida o plano anterior e solicita nova varredura.
  - Novo controle **Organizar por** inspirado no Explorador do Windows (**Nome**, **Tamanho**, **Data de modificação**, **Tipo** + **Crescente** / **Decrescente**), ordenando tamanhos por bytes exatos, datas por timestamp, nomes/tipos com comparação natural e valores ausentes consistentemente no final, cobrindo todo o conjunto filtrado mesmo quando paginado sem perder itens marcados (**189 testes em 42 suítes**).
- **Deep Clean — Etapa 2 (Seleção em massa, Categorias multi-seleção e preservação por ID)** (`session-controller.ts`, `DeepCleanPreviewTab.tsx`, `ipc-channels.ts`, `ipc.ts`, `register.ts`, `preload/index.ts`, `tests/deep-clean-selection-etapa2.test.ts`):
  - Adicionados **Selecionar todos elegíveis** (restrito a itens **Seguros** e elegíveis do resultado atual, com indicação explícita de escopo) e **Limpar seleção** (desmarca toda a sessão, inclusive itens ocultos por filtros), consistentes com a tela **Otimizações**.
  - Novo botão **Categorias** com seleção múltipla para filtragem, contagens por categoria, opção **Todas** e ação separada **Selecionar seguros** por categoria.
  - Barra de resumo da seleção exibindo quantidade total, tamanho estimado, breakdown de risco e aviso explícito quando há itens selecionados ocultos pelos filtros ativos (`deep-clean:eligible-ids`, `deep-clean:selection-summary`).
  - Agrupamento expansível por categoria preservando a seleção por `candidateId` estável; revisão final do plano exibe todos os itens selecionados (inclusive os ocultos por filtros) e nova varredura invalida a seleção anterior (**186 testes em 41 suítes**).

### Corrigido
- **Limpeza Assistida e Manutenção — Etapa 1 (Fim da divergência entre prévia e exclusão)** (`cleanup-manager.ts`, `plan-executor.ts`, `maintenance-service.ts`, `ManagementPages.tsx`, `SystemMaintenanceTab.tsx`, `tests/cleanup-preview-divergence.test.ts`):
  - Eliminada a remoção recursiva (`rm(..., { recursive: true })`) em `CleanupManager`: a varredura de prévia agora congela um snapshot imutável (`scanId` / `planId`) com os arquivos e pastas efetivamente listados.
  - Execução migrada para reutilizar o executor seguro anti-TOCTOU do Deep Clean (`executeFrozenTarget` + `executeFrozenEmptyDirectory`), com revalidação de identidade (`dev`, `ino`, `size`, `mtimeMs`), volume (incluindo detecção de pontos de montagem entre volumes), limites de caminho e cadeia de diretórios sem symlinks/junções. Pastas só são removidas se previstas e comprovadamente vazias (`rmdir`).
  - Chamadas que informam apenas categorias sem `planId` confirmado apenas preparam a prévia (`confirmationRequired: true`) e nunca excluem arquivos.
  - **Ferramentas → Manutenção** (`clean-temp`) migrado para preparar e exigir `tempPlanId` imutável validado contra `tempScopes` antes da execução (`maintenance:prepare-temp-plan`, `cleanup:prepare-plan`).
  - Adicionados 4 testes de regressão em `tests/cleanup-preview-divergence.test.ts` (**183 testes em 40 suítes**).

## [1.8.0] - 2026-12-05

### Adicionado
- **Deep Clean — Etapa 6 (Validação final integrada e fronteira com Drivers)** (`docs/DEEP-CLEAN-DRIVERS-BOUNDARY.md`, `tests/deep-clean-final-validation.test.ts`):
  - Documentada a fronteira estrita entre **Deep Clean** e a área independente **Drivers** com auditoria das 5 referências (Driver Store Explorer, Snappy Driver Installer Origin, OpenDriverUpdater, VOF-Drivers e MichDrivers), mantendo `DriverStore` bloqueado no Deep Clean.
  - Benchmark reproduzível em fixture conhecida (300 arquivos, 40 duplicados) validando varredura, plano imutável, quarentena, restauração SHA-256, análise de armazenamento e integridade das 62 regras do catálogo `v1.4.0` (**179 testes em 39 suítes**).
- **Deep Clean — Etapa 5 (Análise de Armazenamento e Interface Completa)** (`storage-analyzer.ts`, `StorageAnalyzerTab.tsx`, `DeepCleanPreviewTab.tsx`, `ManagementPages.tsx`, `tests/storage-analyzer.test.ts`):
  - Novo serviço somente leitura `StorageAnalyzerService` com pipeline de duplicados em 3 estágios (tamanho → pré-hash parcial 4 KB início/fim → hash completo SHA-256) ignorando hard links (`dev:ino`) para não contabilizar cópias ligadas como duplicados, além de diretórios mais pesados, arquivos grandes, compactados/instaladores, pastas vazias, distribuição por extensão/categoria, filtro por data (`olderThanDays`), cancelamento cooperativo e exportação JSON sanitizada.
  - 4 modos unificados na tela **Limpeza**: **Limpeza rápida**, **Limpeza profunda**, **Personalizada** (com seleção de categorias e controle de importação/ativação do catálogo externo Winapp2) e **Análise de armazenamento**.
  - 3 novos testes em `tests/storage-analyzer.test.ts`, elevando a suíte para **177 testes em 38 arquivos**.
- **Deep Clean — Etapa 4 / Rodada 4.5 (Catálogo Externo Winapp2 opcional)** (`winapp2-parser.ts`, `session-controller.ts`, `ipc-channels.ts`, `register.ts`, `preload/index.ts`, `tests/deep-clean-winapp2-45.test.ts`):
  - Novo parser declarativo estrito `parseWinapp2Subset` (sem embutir `Winapp2.ini` no bundle, preservando compliance CC-BY-SA-4.0): aceita apenas `DetectFile`, `FileKey` (`RECURSE`/`REMOVESELF`), `ExcludeKey` (`FILE`/`PATH`) e `Warning`, bloqueando `RegKey`, `ScriptKey`, `SpecialKey`, variáveis desconhecidas, path traversal, raízes proibidas e raízes amplas demais.
  - Separação entre importação (entra desativado por padrão com hash SHA-256 e procedência verificáveis) e ativação explícita (`deep-clean:external-import`, `deep-clean:external-toggle`, `deep-clean:external-status`), exigindo prévia obrigatória antes de qualquer ação.
  - 2 novos testes em `tests/deep-clean-winapp2-45.test.ts`, elevando a suíte para **174 testes em 37 arquivos** (Etapa 4 completa).
- **Deep Clean — Etapa 4 / Rodada 4.4 (Aplicativos, Desenvolvimento e Diagnóstico)** (`catalog-apps-dev.ts`, `leftovers-diagnostics.ts`, `catalog.ts` v1.4.0, `tests/deep-clean-apps-dev-44.test.ts`):
  - Catálogo ampliado para v1.4.0 (62 regras): 12 aplicativos (**Discord**, **Spotify**, **Teams**, **Zoom**, **Adobe**, **OBS Studio**, **DaVinci Resolve**, **Visual Studio**, **VS Code**, **Microsoft Office**, **Telegram** e **WhatsApp**) e 9 caches de ferramentas de desenvolvimento (**npm**, **Yarn**, **pnpm**, **pip**, **Cargo**, **NuGet**, **Gradle**, **Maven** e **JetBrains IDEs**, todos classificados como `moderate`/`advanced` fora da limpeza rápida automática).
  - Novo módulo `leftovers-diagnostics.ts` para diagnóstico estritamente somente leitura de entradas de inicialização órfãs (`actionPolicy: 'diagnostic-only'`).
  - 3 novos testes em `tests/deep-clean-apps-dev-44.test.ts`, elevando a suíte para **172 testes em 36 arquivos**.
- **Deep Clean — Etapa 4 / Rodada 4.3 (GPU e Jogos)** (`catalog-gpu-games.ts`, `catalog.ts` v1.3.0, `tests/deep-clean-gpu-games-43.test.ts`):
  - Catálogo ampliado para v1.3.0 (41 regras): 5 regras de GPU (**DirectX** `D3DSCache`, **NVIDIA** `DXCache`/`GLCache`/instaladores >72h, **AMD** `DxCache`/`GLCache`/`VkCache`, **Intel** `ShaderCache`, todas com aviso explícito sobre recompilação de shaders) e 9 regras de launchers (**Steam**, **Epic Games**, **Ubisoft Connect**, **EA App**, **Battle.net**, **Riot**, **Xbox**, **GOG Galaxy** e **Rockstar**).
  - Exclusões rígidas preservando 100% de jogos, mods, saves, configurações, capturas e dados de autenticação (`steamapps`, `userdata`, `savegames`, `Mods`, `Screenshots`, `Profiles`, `RiotGamesPrivateSettings*`, `LocalState`, `storage`).
  - 2 novos testes em `tests/deep-clean-gpu-games-43.test.ts`, elevando a suíte para **169 testes em 35 arquivos**.
- **Deep Clean — Etapa 4 / Rodada 4.2 (Navegadores)** (`catalog-browsers.ts`, `catalog.ts` v1.2.0, `tests/deep-clean-browsers-42.test.ts`):
  - Catálogo ampliado para v1.2.0 (27 regras): 14 regras verificadas cobrindo **Chrome**, **Edge**, **Firefox**, **Brave**, **Opera**, **Opera GX** e **Vivaldi** (caches multi-perfil de mídia/GPU/código e relatórios de falha `Crashpad`/`Crash Reports`).
  - Proteção estrita preservando 100% de senhas, autofill, cookies, sessões ativas, favoritos, histórico e extensões (`Login Data`, `Cookies`, `Web Data`, `Bookmarks`, `History`, `Preferences`, `Local State`, `logins.json`, `key4.db`, `cookies.sqlite`, `places.sqlite`, `sessionstore*`).
  - 2 novos testes em `tests/deep-clean-browsers-42.test.ts`, elevando a suíte para **167 testes em 34 arquivos**.
- **Deep Clean — Etapa 4 / Rodada 4.1 (Resíduos do Windows e Ações Oficiais)** (`catalog.ts` v1.1.0, `windows-official-actions.ts`, `DeepCleanPreviewTab.tsx`, `tests/deep-clean-windows-41.test.ts`):
  - Catálogo ampliado para v1.1.0 (13 regras): logs arquivados do CBS (preservando `CBS.log` ativo), logs arquivados do DISM, Minidumps antigos (>7 dias, com suporte a quarentena), cache de Delivery Optimization (>24h) e cache de downloads do Windows Update (`SoftwareDistribution\Download`, >48h), mantendo `WinSxS` e `Windows\Installer` estritamente bloqueados.
  - Novo serviço `WindowsOfficialCleanupService` (`deep-clean:windows-official-status` e `deep-clean:windows-official-run`) com detecção de `Windows.old` + aviso de perda definitiva de rollback, diferenciação explícita entre DISM/Storage Sense e CompactOS (compressão), e execução confirmada irreversível de `DISM /Online /Cleanup-Image /StartComponentCleanup` e `Clear-RecycleBin`.
  - 3 novos testes em `tests/deep-clean-windows-41.test.ts`, elevando a suíte para **165 testes em 33 arquivos**.
- **Deep Clean — Etapa 3 (Execução confirmada, anti-TOCTOU e Quarentena)** (`plan-executor.ts`, `quarantine-manager.ts`, `session-controller.ts`, `database.ts` v9, `DeepCleanPreviewTab.tsx`, `tests/deep-clean-execution.test.ts`):
  - Plano imutável congelado por IDs de sessão/candidatos (`deep-clean:plan-create`), impedindo envio de caminhos crus pelo renderer.
  - Revalidação anti-TOCTOU da cadeia completa de diretórios (rejeitando qualquer symlink/reparse point) e da identidade do arquivo (`dev`, `ino`, `size`, `mtimeMs`) antes de cada operação (`skipped-changed`, `skipped-reparse`, `skipped-in-use`).
  - Nova migração SQLite **v9** (`deep_clean_quarantine`) + `QuarantineManager` com SHA-256, cálculo separado de espaço ainda ocupado pela quarentena, restauração sem sobrescrever conflitos por padrão e expurgo sob confirmação.
  - Execução controlada com confirmação separada obrigatória para exclusão permanente (`confirmedIrreversible: true`), botão **Parar após o item atual** e gravação no histórico (`db.recordOperation`).
  - 5 novos testes em `tests/deep-clean-execution.test.ts`, elevando a suíte para **162 testes em 32 arquivos**.
- **Deep Clean — Etapa 2 (Motor de varredura real em leitura)** (`src/core/deep-clean/`, `src/shared/types/deep-clean.ts`, `DeepCleanPreviewTab.tsx`, `tests/deep-clean-scanner.test.ts`):
  - Novo motor somente leitura em TypeScript: controlador de sessão cancelável (`DeepCleanSessionController`), catálogo versionado `v1.0.0` com 8 regras iniciais de temporários, diagnósticos e caches, expansor de caminhos com raízes fechadas e suporte a caminhos longos (`\\?\`), enumerador assíncrono com throttling cooperativo (`setImmediate`), deduplicação de regras sobrepostas, detecção de hard links (`dev:ino`) separando tamanho lógico de estimativa recuperável e rejeição de reparse points/symlinks.
  - Novos canais IPC somente leitura (`deep-clean:catalog`, `deep-clean:scan-start`, `deep-clean:scan-cancel`, `deep-clean:scan-status`, `deep-clean:scan-page`, `deep-clean:export-preview` e evento `deep-clean:scan-progress`) com validação Zod.
  - Nova aba **Deep Clean (Prévia em leitura)** integrada à tela **Limpeza** com progresso em tempo real, distinção entre relatório completo/parcial/cancelado, filtros por categoria/risco/busca, paginação e exportação JSON sanitizada.
  - 6 novos testes em `tests/deep-clean-scanner.test.ts`, elevando a suíte para **157 testes em 31 arquivos**.

### Documentação
- **Deep Clean — Etapa 1 (Auditoria e projeto técnico)** (`docs/DEEP-CLEAN-AUDIT.md`, `docs/DEEP-CLEAN-PLAN.md`):
  - Rastreamento completo UI → preload → IPC → serviço → sistema de arquivos dos fluxos de Limpeza, Manutenção, Armazenamento, Inicialização e Drivers no CoreShift `v1.7.0` (`64fbbf8`), documentando redundâncias e riscos reais do `CleanupManager` atual.
  - Auditoria comparativa das 7 referências (Kleaner, Winapp2, BitBroom, Czkawka, FluentCleaner, BleachBit e Deltempo) com separação de licenças (bloqueio explícito de cópia de código/CleanerML GPLv3+ do BleachBit e isolamento CC-BY-SA-4.0 do Winapp2 como catálogo externo opcional).
  - Projeto arquitetural em Electron/TypeScript, contratos de dados e IPC, catálogo inicial da Etapa 2, modelo de ameaças, quarentena/recuperação, métricas e critérios de aceite por etapa.

## [1.7.0] - 2026-12-05

### Adicionado
- **Etapa 4 — Validação integrada** (`tests/debloat-e2e-validation.test.ts`, `docs/DEBLOAT-COVERAGE.md`):
  - Suíte integrada cobrindo Windows 10, Windows 11 24H2 e edição LTSC (`EnterpriseS`), validando preservação de Microsoft Store e WinGet (`Microsoft.DesktopAppInstaller`) pós-lote Debloat, idempotência na reexecução (`ALREADY_APPLIED`), integridade SHA-256 de snapshots e reversão completa (**151 testes em 30 suítes**).
- **Etapa 3B — Recursos avançados (Personalização, ajustes de sistema e remoção elevada via DISM)** (`catalog.ts`, `apps-manager.ts`, `DebloatInventoryView.tsx`, `ipc-channels.ts`, `schemas/ipc.ts`, `register.ts`, `preload/index.ts`, `tests/debloat-advanced-3b.test.ts`):
  - Adicionadas 11 preferências reversíveis ao catálogo de otimizações: Modo Escuro (`SystemUsesLightTheme`/`AppsUseLightTheme`), cor de destaque na barra/Iniciar e barras de título, ícones *Arquivos do Usuário* e *Painel de Controle*, Caminhos Longos (`LongPathsEnabled`), desativar Inicialização Rápida (`HiberbootEnabled`), políticas oficiais do Edge (`StartupBoostEnabled`/`BackgroundModeEnabled`, `HideFirstRunExperience`), dados de diagnóstico no nível Obrigatório (`AllowTelemetry = 1`) e Num Lock inicial (somente desktop).
  - Habilitada remoção elevada individual via `dism.exe` sem shell (`debloat:remove-elevated`) para pacotes provisionados não protegidos, Optional Features permitidas (`PowerShell 2.0`, `Recall`) e Capabilities seguras (`StepsRecorder`, `WordPad`, `MathRecognizer`, `PowerShell ISE`, `WMP clássico`), preservando autenticação (`Hello.Face`), acessibilidade (`Speech`/`Handwriting`), `MediaPlayback`, Microsoft Store, WinGet e runtimes, com detecção de reinicialização pendente (`3010`) e registro no histórico.
  - 3 novos testes em `tests/debloat-advanced-3b.test.ts`, elevando a suíte para **149 testes em 29 arquivos**.
- **Etapa 3A — Preferências reversíveis do Explorador e Barra de Tarefas** (`catalog.ts`, `registry-reader.ts`, `registry-writer.ts`, `engine.ts`, `tools-service.ts`, `OptimizationsPage.tsx`, `tests/explorer-taskbar-prefs.test.ts`):
  - Estendido o motor de Registro para suportar valor padrão `(Default)` (`/ve`) e exclusão segura da subchave na reversão (`deleteKeyOnRevert`), permitindo aplicar e reverter o menu de contexto clássico do Windows 11 com snapshot SHA-256.
  - Adicionadas 17 preferências reversíveis (HKCU, sem exigir Admin) ao catálogo de otimizações com validação estrita por OS/build: arquivos ocultos, extensões, arquivos protegidos, abrir em Este Computador, descrições pop-up, menu de contexto clássico (Win11 22000+), *Finalizar tarefa* na barra (Win11 22621+), alinhamento à esquerda (Win11), ocultar Widgets (Win11), ocultar Visão de tarefas, busca como ícone, sempre mostrar ícones na bandeja (Win10), ícone *Este Computador* na área de trabalho, aceleração do mouse (3 chaves `REG_SZ`), animações da barra, Aero Peek e contorno ao arrastar.
  - Adicionada ação explícita opcional para reiniciar o Windows Explorer (`tools:restart-explorer` com `confirmed: true`, sem shell) no relatório de aplicação quando uma alteração requer `restart: 'explorer'`.
  - 4 novos testes em `tests/explorer-taskbar-prefs.test.ts`, elevando a suíte para **146 testes em 28 arquivos**.
- **Etapa 2B — Remoção seletiva de apps opcionais do usuário atual** (`apps-manager.ts`, `DebloatInventoryView.tsx`, `ipc-channels.ts`, `schemas/ipc.ts`, `register.ts`, `preload/index.ts`, `tests/debloat-batch.test.ts`):
  - Fluxo de seleção múltipla (todos os itens abrem desmarcados) com preset revisável **Apps promocionais** (apenas seleciona candidatos opcionais sem ação individual, nunca executa automaticamente), painel obrigatório de prévia com identificador exato (`name` + `PackageFullName`), dependências, efeito esperado e método oficial de reinstalação.
  - Fila sequencial no backend (`debloat:batch-start`, `debloat:batch-stop-after-current`, `debloat:queue-state`, evento `debloat:queue-changed`) com revalidação imediata de proteção antes de cada item, isolamento de falhas parciais, opção **Parar após o item atual** e gravação no histórico de operações (`db.recordOperation`).
  - 4 novos testes em `tests/debloat-batch.test.ts`, elevando a suíte para **142 testes em 27 arquivos**.
- **Etapa 2A — Inventário ampliado e classificação de Debloat (somente leitura)** (`debloat-catalog.ts`, `debloat-inventory.ps1`, `apps-manager.ts`, `DebloatInventoryView.tsx`, `tests/debloat-inventory.test.ts`):
  - Catálogo declarativo com 57 entradas cobrindo apps/utilitários, jogos/mídia, produtividade/sincronização, recursos opcionais, acessibilidade/ferramentas e componentes protegidos.
  - Novo script somente leitura `scripts/powershell/debloat-inventory.ps1` (registrado na allowlist `POWERSHELL_SCRIPTS`) para consultar pacotes provisionados (`Get-AppxProvisionedPackage`), Optional Features (`Get-WindowsOptionalFeature`) e Capabilities (`Get-WindowsCapability`), degradando com segurança para `requires-admin` sem falhar quando executado como usuário comum.
  - Proteção reforçada em `PROTECTED_APP_PATTERNS` para incluir `Microsoft.WindowsAppRuntime*`, `Microsoft.Winget.Source*`, `Microsoft.Windows.Search*`, `Microsoft.DirectX*` e `OneCoreUAP.OneSync`, além de marcação explícita de ação individual e dependências para `Microsoft.XboxIdentityProvider`, OneDrive e Office suíte Win32.
  - Novo canal IPC `debloat:inventory` e visão dedicada na tela **Debloat** com filtros por estado, escopo e categoria, preservando a remoção apenas em `appx-user` elegíveis.
  - 6 novos testes em leitura (`tests/debloat-inventory.test.ts`), elevando a suíte para **138 testes em 26 arquivos**.

### Documentação
- **Etapa 1 — Auditoria de cobertura Debloat (referência Unattend Generator `c112aa8`)** (`docs/DEBLOAT-COVERAGE.md`):
  - Criada a matriz completa cobrindo todas as 15 áreas funcionais do formulário do Windows Unattend Generator e todos os 57+ itens de aplicativos/recursos da Etapa 2, com equivalências verificadas no CoreShift `v1.6.0` (`97a8f58`), classificações (*Já existe*, *Implementar*, *Somente inventário*, *Somente Windows Setup*, *Fora do escopo*), compatibilidade por Windows/edição/build, escopo, risco, dependências, evidência, recuperação e plano de testes.
  - Mapeadas as lacunas arquiteturais para as rodadas 2A, 2B, 3A e 3B (inventário de provisionados/capabilities/optional features, suporte a `(Default)`/`REG_BINARY` no motor de registro e reinício opcional do Explorer).

## [1.6.0] - 2026-12-04

### Melhorado
- **Identidade visual, ícones e metadados em 2 níveis nos aplicativos** (`AppListItemCard.tsx`, `ManagementPages.tsx`, `AppsUpdaterTab.tsx`, `EssentialsInstallerTab.tsx`, `apps-list.ps1`, `app-icon-resolver.ts`, `apps-manager.ts`):
  - Novo componente compartilhado `AppListItemCard` aplicado em **Aplicativos instalados**, **Debloat**, **Atualizar aplicativos** e **Instalar essenciais**, com linha principal (ícone local ou fallback neutro, nome amigável em destaque e badges de estado), linha de metadados sempre visível (nome do pacote, tipo `Appx/MSIX` ou `Win32`, origem de instalação confirmada, ID copiável e versão/`instalada → disponível`) e detalhes expansíveis (`Ver detalhes`).
  - Resolução de nomes localizados (`AppxManifest.xml` + `Get-StartApps` para `ms-resource:`), separação entre publicador amigável e certificado X.500 (`CN=...`), distinção explícita entre tipo de pacote (`Appx/MSIX`) e origem de instalação (somente `SignatureKind === 'Store'` confirma Microsoft Store; oferta WinGet não implica origem WinGet) e preservação de entradas distintas com o mesmo `DisplayName`.
  - Carregamento de ícones em segundo plano com cache LRU limitado, validação de magic bytes e limite de 256 KB, proteção contra path traversal, extração segura de `.exe`/`.dll` via `app.getFileIcon` sem executar binários e envio apenas de `appId` via IPC (`apps:resolve-icon`).
  - Correção da orientação de reinstalação no Debloat para nunca montar `winget install "<nome-interno-appx>"` sem `wingetId` e `wingetSource` confirmados, mantendo remoção/proteção ancoradas no identificador imutável do pacote e exibição dupla na confirmação.
  - 12 novos testes em `tests/apps-metadata-and-icons.test.ts`, elevando a suíte para **132 testes em 25 arquivos**.

## [1.5.4] - 2026-12-04

### Corrigido
- **Achados do log real da Gigabyte B550M K** (`src/core/drivers-center/compatibility-evaluator.ts`, `source-discovery.ts`):
  - Corrigido falso positivo no `AMD SMBUS` (`2.0.0.26`), que comparava o driver individual contra a versão da suíte AMD Chipset (`6.10.17.152`).
  - Corrigido falso *Compatibilidade inconclusiva* no `Realtek PCIe GbE` e `Realtek(R) Audio` quando WUA e Microsoft Update Catalog retornavam `no-results`.
  - Microsoft Update Catalog agora consulta até 3 Hardware IDs em ordem de especificidade (`SUBSYS&REV` → `SUBSYS` → `VEN&DEV`), evitando parar antes do ID principal da Realtek/AMD/Intel.

### Adicionado
- **Etapas 3 e 4 — Expansão AMD (AM4/AM5) e Intel (H610/B660/B760/Z690/Z790)** (`src/core/drivers-center/board-profiles.ts`, `docs/DRIVERS-COVERAGE-MATRIX.md`):
  - Adicionados perfis oficiais por modelo, variante Wi-Fi/DDR4-DDR5 e revisão para Gigabyte, ASUS, MSI e ASRock (B550M, B450M, A520, X570, B650/A620, H610, B660, B760 e Z790).
  - Diferenciação explícita entre driver **Intel Management Engine Interface (MEI)** e firmware do Management Engine, preservando **Intel VMD/RAID** em *Somente inventário*.
  - Criada a matriz de cobertura documentada em `docs/DRIVERS-COVERAGE-MATRIX.md` e 3 novos testes em `tests/drivers-amd-intel-expansion.test.ts` (**120 testes em 24 suítes**).

## [1.5.3] - 2026-12-04

### Adicionado
- **Etapas 1 e 2 — Diagnóstico exportável `.log` e cobertura Gigabyte B550M K** (`src/core/drivers-center/board-profiles.ts`, `scan-log.ts`, `compatibility-evaluator.ts`, `DriversPage.tsx`):
  - Novo estado inicial **Aguardando consulta** (`awaiting-query` / `SOURCE_NOT_RUN`) antes da busca nas fontes oficiais.
  - Exportação sob demanda **Exportar log desta varredura** em JSON Lines UTF-8 (`.log`, nome `coreshift-drivers-YYYY-MM-DD-HHMMSS.log`), com os 6 tipos de registro (`session_start`, `device_inventory`, `source_query`, `candidate_evaluation`, `device_decision`, `session_end`), pseudonimização de instâncias e sanitização de nome de PC, usuário, caminhos pessoais e credenciais.
  - Detecção explícita de revisão desconhecida (`x.x` → `OEM_REVISION_UNKNOWN`) e seletor para confirmação manual da revisão física da placa-mãe (**Gigabyte B550M K** rev. `1.0`, `1.1`, `1.2`, direcionando à URL oficial exata da revisão).
  - Separação explícita entre versão da suíte AMD Chipset e versão individual do driver **AMD GPIO Controller** (`ACPI\VEN_AMDI&DEV_F030`), e encaminhamento de áudio HDMI/DisplayPort de GPU (`HDAUDIO\FUNC_01&VEN_1002&DEV_AA01`) para **Drivers de vídeo** (`gpu-audio-redirect` / `GPU_AUDIO_DELEGATED`), mantendo o áudio integrado Realtek separado.
  - Suíte expandida para **117 testes automatizados** em 23 arquivos (`tests/drivers-b550m-log.test.ts`).

## [1.5.2] - 2026-12-04

### Adicionado
- **Análise explicável de compatibilidade e descoberta multi-fonte em Drivers → Placa-mãe e componentes** (`src/core/drivers-center/source-discovery.ts`, `compatibility-evaluator.ts`, `scripts/powershell/wua-driver-search.ps1`, `src/renderer/pages/DriversPage.tsx`):
  - Consulta sob demanda com timeout, cancelamento (`Cancelar busca nas fontes`) e cache com prazo para **Windows Update Agent (COM)**, **Microsoft Update Catalog** (enviando apenas o Hardware ID mais específico) e **OEM/Fornecedor**.
  - Normalização preservando `SUBSYS`, `REV` e `MI`, além de detecção positiva de **Driver nativo do Windows em uso** (`usbxhci.inf`, `spaceport.inf`, etc.).
  - 6 estados explicáveis por dispositivo: *Atualização compatível encontrada*, *Sem atualização nas fontes consultadas*, *Driver nativo do Windows em uso*, *Candidato incompatível*, *Compatibilidade inconclusiva* (com evidência ausente e ação recomendada) e *Somente inventário* (protegido mesmo quando fontes externas retornam candidatos).
  - Painel de evidências exibindo status individual de cada fonte consultada, Hardware ID usado na correspondência e candidatos rejeitados (nome-apenas, subsistema divergente, build/arquitetura ou ramo OEM).
  - 7 novos testes de regressão em `tests/drivers-compatibility.test.ts` cobrindo os 4 casos reais (Qualcomm QCA9565, Realtek PCIe FE `SUBSYS_078C1028`, Intel USB 3.0 `usbxhci.inf` e `ROOT\Spaceport`), elevando a suíte para **115 testes em 22 arquivos**.

## [1.5.1] - 2026-12-04

### Corrigido
- **Scanner PnP de periféricos e componentes** (`scripts/powershell/pnp-devices.ps1`): corrigido conflito com a variável automática somente leitura `$PID` do PowerShell (que fazia o loop encerrar com 0 dispositivos), adicionado `try/catch` por item e suporte ao formato Bluetooth HID/HOGP (`VID&02XXXX_PID&YYYY`).

### Adicionado
- **Cobertura ampliada de periféricos** (`src/core/drivers-center/peripherals-catalog.ts`):
  - **AULA F75**: reconhecimento em todos os modos (USB, 2.4 GHz multi-VID `258A`/`3554`/`0C45` e Bluetooth pelo nome reportado pelo firmware).
  - **Linha Logitech G**: adicionados **G603 LIGHTSPEED**, **G403 HERO**, **G403 Prodigy**, **G305**, **G203/G102**, **G502 X**, **G703**, **G903**, **G PRO Wireless / SUPERLIGHT 2** e teclados Logitech G (PRO, G213, G512, G513, G915), além das opções no seletor de receptores compartilhados.
  - Deduplicação inteligente de interfaces USB compostas priorizando nomes não genéricos e 2 novos testes automatizados (**108/108 testes** em 21 suítes).

## [1.5.0] - 2026-12-04

### Adicionado
- **Área Drivers — Periféricos e Placa-mãe e componentes** (`src/core/drivers-center/`, `scripts/powershell/pnp-devices.ps1`, `src/renderer/pages/DriversPage.tsx`, migração **SQLite v8**):
  - Coleta PnP somente leitura sem elevação (`Win32_ComputerSystem`, `Win32_BaseBoard` com revisão, `Win32_PnPEntity`, `Win32_PnPSignedDriver`), diferenciando notebooks/desktops OEM de PCs montados com placa-mãe avulsa e registrando `VID/PID/MI` (USB/Bluetooth) e `VEN/DEV/SUBSYS` (PCI).
  - **Guia Periféricos**: cobertura explícita inicial para **Logitech**, **Razer**, **AKKO**, **AULA**, **Attack Shark** e **Redragon**, separando *Driver do dispositivo* (*Funcionando com driver do Windows* para HID nativo), *Aplicativo de configuração* (Logitech G HUB vs. Logi Options+, Razer Synapse 3/4, AKKO Cloud, etc.), *Configurador web* e *Firmware* (somente consulta), além de detecção de receptores compartilhados ambíguos (*Modelo não confirmado* com confirmação explícita).
  - **Guia Placa-mãe e componentes**: cobertura para Ethernet, Wi-Fi, Bluetooth, chipset, áudio e USB, mais controladores de armazenamento (SATA/RAID/VMD/NVMe) em modo *Somente inventário*. Prioriza o suporte OEM em notebooks/PCs de marca (bloqueando pacotes genéricos incompatíveis), valida revisão da placa-mãe e cruza a placa com o chip real detectado (`VEN/DEV/SUBSYS`).
  - **Instalação, validação e recuperação**: fila sequencial com todos os itens desmarcados, *Ignorar esta versão* (SQLite v8 `driver_ignored_versions`), filtro de itens acionáveis, download de hosts oficiais com validação de redirecionamentos, hash SHA-256 (quando publicado), assinatura Authenticode e publicador esperado, exportação do pacote anterior via `pnputil /export-driver` quando suportado, instalação INF via `pnputil /add-driver ... /install` respeitando a classificação do Windows (*Mantido pelo Windows*) e verificação automática pós-reinicialização (SQLite v8 `driver_pending_reboot`).
  - Preservada integralmente a aba **Drivers de vídeo** em *Placa de vídeo* (com atalho direto na área *Drivers*).
  - Suíte expandida para **106 testes automatizados** em 21 arquivos (`tests/drivers-center.test.ts`).

## [1.4.0] - 2026-12-04

### Adicionado
- **Aplicativos → Atualizar aplicativos** (`src/core/windows-mgmt/apps-updater.ts`, `winget-lock.ts`, `winget-adapter.ts`, `src/renderer/components/AppsUpdaterTab.tsx`):
  - Consulta sob demanda via WinGet (`Buscar atualizações`) diferenciando *Nenhuma atualização encontrada*, *WinGet indisponível* e *Consulta inconclusiva*.
  - Seleção individual e *Selecionar todas as elegíveis* (todos desmarcados por padrão), revisão obrigatória antes de iniciar, suporte a Chrome, WinRAR e VLC quando instalados e com oferta inequívoca, bloqueio de IDs truncados (`…`) e pacotes fixados (*pinned*).
  - Execução sequencial (um pacote por vez) com correspondência exata de ID e fonte, revalidação antes de cada item (*Nova revisão necessária* se a versão/fonte mudar após a confirmação), controle de concorrência compartilhado com *Instalar essenciais* (`WinGetQueueLock`), parada segura após o item atual, repetição seletiva de falhas e registro completo no histórico.
- **Ferramentas → Manutenção do sistema** (`src/core/tools/maintenance-service.ts`, `src/core/windows-mgmt/cleanup-manager.ts`, `src/renderer/components/SystemMaintenanceTab.tsx`):
  - Guia dedicada com 6 operações revisáveis (execução individual, fila personalizada ou predefinição *Manutenção completa*): `DISM /Online /Cleanup-Image /RestoreHealth`, `sfc /scannow`, `chkdsk <unidade> /scan`, `chkdsk <unidade> /f`, *Limpar cache DNS* (reaproveitando `NetworkService.flushDns()`) e *Limpar temporários* (reaproveitando `CleanupManager` com escopos separados `%TEMP%` e `%SystemRoot%\Temp` e proteção contra symlinks/junções via `lstat`).
  - Ordem canônica automática `DISM → SFC` (deixando o SFC pendente de decisão caso o DISM falhe), detecção nativa da unidade do Windows, confirmação específica para limpeza de temporários e `chkdsk /f`, ponto de restauração opcional com pausa para decisão em caso de falha/indisponibilidade, cópia legível da configuração selecionada, parada após a operação atual e exportação de log sanitizado.
- **Testes automatizados** (`tests/updates-and-maintenance.test.ts`): 9 novos testes com executores simulados elevando a suíte para **97 testes em 20 arquivos**.

## [1.3.4] - 2026-12-04

### Corrigido
- **Scanner pós-instalação de aplicativos essenciais** (`src/core/windows-mgmt/winget-adapter.ts`, `essentials-installer.ts`):
  - Aumentado o timeout de `winget list`/`show` para 60s com `--accept-source-agreements`, limpeza de códigos ANSI/spinners `\r` e suporte a IDs truncados com reticências (`…`).
  - Adicionado fallback rápido no inventário local (Registro `Uninstall` + `AppxPackage`) e nova tentativa curta pós-instalação (1,5s), eliminando falsos *"Resultado inconclusivo"* após instalações bem-sucedidas.
- **Catálogo de essenciais** (`src/core/windows-mgmt/essentials-catalog.ts`): removidos **Microsoft 365 (Office)** (`Microsoft.Office`) e **WhatsApp** (`9NKSQGP7F2NH`) que travavam na fila de instalação (catálogo mantido com 16 pacotes verificados na fonte `winget`), e adicionado atraso de espera de 15s após o **Adobe Acrobat Reader** para concluir o instalador em segundo plano sem conflitar com o próximo item.

## [1.3.3] - 2026-12-04

### Adicionado
- **Catálogo de aplicativos essenciais expandido para 18 pacotes** (`src/core/windows-mgmt/essentials-catalog.ts`, `winget-adapter.ts`): incluídos **Git** (`Git.Git`), **Microsoft 365** (`Microsoft.Office`), **Riot Games / Riot Client** (`RiotGames.Valorant.BR`), **Java JRE 8** (`Oracle.JavaRuntimeEnvironment`), **ChatGPT** (`OpenAI.ChatGPT`), **Claude** (`Anthropic.Claude`), **Opera GX** (`Opera.OperaGX`), **Spotify** (`Spotify.Spotify`), **Adobe Acrobat Reader 64-bit** (`Adobe.Acrobat.Reader.64-bit`) e **WhatsApp** (`9NKSQGP7F2NH`, fonte oficial `msstore`).

## [1.3.2] - 2026-12-04

### Adicionado
- **Instalador NSIS anti-conflitos (`build/installer.nsh`)**: detecta qualquer instalação anterior do CoreShift (`HKCU`/`HKLM`) antes de instalar a nova versão, exige a desinstalação da versão antiga (oferecendo abrir o desinstalador oficial automaticamente e reconfirmando a remoção) e preserva configurações, backups e histórico em `%APPDATA%\CoreShift`.

## [1.3.1] - 2026-12-04

### Corrigido
- **Leitura resiliente de bateria em notebooks (`scripts/powershell/battery-sleep.ps1`)**: isoladas individualmente as 4 consultas `root/wmi` (`BatteryStaticData`, `BatteryFullChargedCapacity`, `BatteryCycleCount` e `BatteryStatus`) para que a ausência de uma classe no firmware/ACPI (como `BatteryCycleCount`) não derrube a leitura de capacidade de projeto, capacidade atual e saúde/desgaste da bateria.

## [1.3.0] - 2026-12-04

### Adicionado
- **Aba Drivers de vídeo** (`src/core/gpu-drivers/compatibility.ts`, `gpu-drivers-service.ts`, `scripts/powershell/gpu-software-detect.ps1`, `verify-signature.ps1`, `src/renderer/components/GpuDriversTab.tsx`, integrada em *Placa de vídeo*):
  - Identificação separada de cada GPU (integrada e dedicada) usando IDs PCI (`VEN`, `DEV`, `SUBSYS`), versão/build/arquitetura do Windows, driver instalado e presença de **AMD Software: Adrenalin Edition** ou **NVIDIA App**.
  - Normalização de versões comerciais (ex.: NVIDIA WDDM `32.0.15.6636` → `566.36`), classificação de compatibilidade (AMD Adrenalin, NVIDIA App, GPUs antigas somente driver/legado, driver já atualizado, notebook/híbrido OEM ou ramo profissional, e modelo ambíguo com consulta manual oficial).
  - Download restrito a hosts oficiais (`drivers.amd.com`, `us.download.nvidia.com`, etc.) com validação de redirecionamentos, verificação de SHA-256 e assinatura Authenticode + publicador esperado antes de abrir qualquer instalador interativo.
  - Migração **SQLite v7** (`gpu_driver_pending`) preservando atualizações pendentes de reinicialização e reconciliando automaticamente na próxima abertura do CoreShift.
  - Suíte expandida para **86 testes automatizados** em 19 arquivos (`tests/gpu-drivers.test.ts`).

## [1.2.0] - 2026-12-04

### Adicionado
- **Catálogo de aplicativos essenciais expandido para 8 pacotes** (`src/core/windows-mgmt/essentials-catalog.ts`): incluídos **CPU-Z** (`CPUID.CPU-Z`), **Hydra Launcher** (`HydraLauncher.Hydra`), **Radmin VPN** (`Famatech.RadminVPN`) e **Visual Studio Code** (`Microsoft.VisualStudioCode`), todos verificados na fonte oficial `winget`.

## [1.1.1] - 2026-12-04

### Corrigido
- **Detecção do WinGet (App Execution Alias)** (`src/core/windows-mgmt/winget-adapter.ts`): removido o uso de `fs.existsSync()` em `%LOCALAPPDATA%\Microsoft\WindowsApps\winget.exe` (que retornava `false` no Node.js para reparse points de 0 bytes), passando a validar o executável diretamente via `execFile` sem shell.
- **Link oficial da Microsoft Store** (`src/shared/constants/app.ts`): adicionado `apps.microsoft.com` à `EXTERNAL_URL_ALLOWLIST` para permitir a abertura do botão *Obter Instalador de Aplicativo (Microsoft)*.

## [1.1.0] - 2026-12-04

### Adicionado
- **Instalar aplicativos essenciais via WinGet** (`src/core/windows-mgmt/essentials-catalog.ts`, `winget-adapter.ts`, `essentials-installer.ts`, `src/renderer/components/EssentialsInstallerTab.tsx`, aba *Instalar essenciais* em *Aplicativos*):
  - Catálogo fechado no backend com **Steam** (`Valve.Steam`), **Discord** (`Discord.Discord`), **Lightshot** (`Skillbrains.Lightshot`) e **7-Zip** (`7zip.7zip`), todos na fonte oficial `winget` — excluindo explicitamente WinRAR, Google Chrome e VLC (já instalados pelo autounattend).
  - Status transparente por item (*Instalado*, *Disponível*, *Pacote indisponível*, *Verificação inconclusiva*), seleção individual e *Selecionar todos disponíveis* começando tudo desmarcado, revisão com fonte e aviso de UAC/termos antes da confirmação explícita.
  - Fila sequencial no processo principal (preservada ao trocar de aba), sem shell, respeitando o fluxo oficial e verificação de integridade do WinGet, com pré e pós-verificação do pacote, opção *Parar após o aplicativo atual*, nova tentativa para itens com falha, atualização automática do inventário e registro no histórico de operações do CoreShift.
  - Suíte expandida para **81 testes automatizados** em 18 arquivos (`tests/essentials-installer.test.ts` com adaptador WinGet simulado).

## [1.0.3] - 2026-12-04

### Melhorado
- **Otimizações e Privacidade** (`src/renderer/pages/OptimizationsPage.tsx`): otimizações já aplicadas (estado `applied`) deixam de ser selecionáveis (checkbox desabilitado e ignorado na seleção em lote e nos perfis), voltando a ficar selecionáveis automaticamente caso sejam revertidas no *Histórico e restauração*.

## [1.0.2] - 2026-12-04

### Melhorado
- **Menu lateral interativo e independente** (`src/renderer/components/Sidebar.tsx`, `src/renderer/layouts/AppShell.tsx`, `src/renderer/lib/navigation.ts`, `src/renderer/styles/index.css`):
  - Painel lateral visualmente separado do conteúdo principal com fundo próprio, borda sutil, cantos arredondados e espaçamento.
  - Agrupamento por assunto (*Visão geral* no topo; grupos *Desempenho*, *Sistema* e *Diagnóstico e ferramentas* com rolagem independente no centro; *Configurações* e versão real fixos no rodapé).
  - Modo recolhido persistente com tooltips acessíveis no hover e no foco por teclado, estados distintos de seleção (`aria-current="page"`), hover e foco (`:focus-visible`), suporte a temas claro/escuro, cor de destaque e movimento reduzido.

## [1.0.1] - 2026-12-04

### Melhorado
- **Otimizações e Privacidade** (`src/renderer/pages/OptimizationsPage.tsx`): desmarca automaticamente as caixas de seleção dos itens após serem aplicados com sucesso (mantendo marcados apenas eventuais itens que falharem para revisão).

## [1.0.0] - 2026-12-04

### Primeira Versão Estável
- **Auditoria final de segurança e integridade** (`tests/release-audit.test.ts`, `docs/RELEASE-CHECKLIST-1.0.0.md`):
  - Verificação automatizada garantindo ausência de flags inseguras (`shell: true`, `nodeIntegration: true`, `contextIsolation: false`, `sandbox: false`, `webSecurity: false`) em todo `src/`.
  - Auditoria de 100% dos scripts em `scripts/powershell/*.ps1` confirmando registro fechado em `POWERSHELL_SCRIPTS` e operação estritamente somente leitura.
  - Confirmação de todos os Electron Fuses obrigatórios em `electron-builder.yml` (`asar`, `runAsNode: false`, `onlyLoadAppFromAsar: true`, `enableEmbeddedAsarIntegrityValidation: true`, `requestedExecutionLevel: asInvoker`).
- **Todos os 21 módulos ativos, integrados e cobertos por 73 testes automatizados** em 17 arquivos (`Vitest`).
- **Documentação consolidada** (`README.md`, `ROADMAP.md`, `docs/PROJECT-STATUS.md`, `docs/TESTING.md`, `docs/RELEASE-CHECKLIST-1.0.0.md`) e instalador NSIS `CoreShift-Setup-1.0.0-x64.exe` verificado via `SHA256SUMS.txt`.

## [0.6.0] - 2026-12-04

### Adicionado
- **Pipelines CI e Release reproduzíveis** (`.github/workflows/ci.yml`, `.github/workflows/release.yml`, `scripts/verify-release.mjs`):
  - Validação automatizada em `windows-latest` (`npm ci`, `typecheck`, `test`, `icons`, `build`) a cada push/PR na `main`.
  - Workflow de release por tag `v*.*.*` com empacotamento NSIS x64, geração de `SHA256SUMS.txt` e verificação automática de integridade via `npm run verify:release`.
- **Otimização de bundle, carregamento e resiliência da interface**:
  - `React.lazy` + `<Suspense>` para carregamento sob demanda das páginas secundárias em `src/renderer/App.tsx` (mantendo *Visão geral* instantânea).
  - Code-splitting no `electron.vite.config.ts` separando `vendor-react`, `vendor-charts` (Recharts) e `vendor-icons` (Lucide) em chunks dedicados.
  - `ErrorBoundary` (`src/renderer/components/ErrorBoundary.tsx`) isolando falhas inesperadas por rota com recuperação imediata sem fechar o aplicativo.
- **Testes de integração e contratos estruturais** (`tests/integration.test.ts`):
  - Garante 21/21 módulos ativos com IDs únicos, 100% dos canais `IPC_INVOKE` cobertos por handlers em `register.ts`, idempotência das migrações SQLite v1..v6 e validação de `SHA256SUMS.txt` contra adulteração.
  - Suíte expandida para **69 testes automatizados** em 16 arquivos.

## [0.5.0] - 2026-12-04

### Adicionado
- **Rede e Internet** (`src/core/network/network-service.ts`, `scripts/powershell/network-info.ps1`, tela *Rede e internet*):
  - Inspeção real de adaptadores de rede (status, link speed, MAC, IPv4/IPv6, gateway, DNS e DHCP) com fallback via `os.networkInterfaces()`.
  - Teste real de **latência média, mínima/máxima, jitter e perda de pacotes** via `ping.exe` (suportando `pt-BR` e `en-US`) com validação estrita do destino.
  - Limpeza segura de cache DNS (`ipconfig /flushdns`) e exportação JSON com opção de ocultação de IP, MAC e hostname.
- **Ferramentas do Sistema** (`src/core/tools/tools-service.ts`, tela *Ferramentas*):
  - Atalhos administrativos oficiais do Windows com allowlist fechada (`ms-settings:*` e `windowsdefender:`).
  - Verificação de **TRIM** (`fsutil behavior query DisableDeleteNotify`) e status de saúde dos discos.
  - Verificações de integridade **somente leitura** (`SFC /verifyonly`, `DISM /CheckHealth`, `DISM /ScanHealth`) com detecção clara de privilégios de Administrador.
  - Guia seguro e educativo de BIOS/UEFI (XMP/EXPO, Resizable BAR, TPM/Secure Boot).
- **Benchmarks Controlados** (`src/core/benchmarks/benchmark-service.ts`, tela *Benchmarks*, migração **SQLite v6** `benchmark_runs`):
  - Testes locais reproduzíveis de **CPU** (single-thread e multi-thread via `worker_threads`), **Memória RAM** (escrita/cópia/leitura em MB/s) e **Armazenamento** (escrita/leitura sequencial em arquivo temporário isolado com limpeza garantida).
  - Histórico persistido com **comparação antes/depois** em delta percentual real.
- Todos os **21 módulos** do menu lateral agora estão ativos e funcionais.
- Suíte expandida para **65 testes automatizados** em 15 arquivos (`tests/v050.test.ts`).

## [0.4.0] - 2026-12-04

### Adicionado
- **Modo Gaming e Biblioteca de Jogos** (`src/core/gaming/gaming-service.ts`, `scripts/powershell/games-detect.ps1`, tela *Gaming*):
  - Detecção local somente leitura de jogos instalados nas 7 plataformas: **Steam** (VDF/ACF), **Epic Games** (`.item`), **Xbox / Microsoft Store** (`XboxGames`), **GOG Galaxy**, **EA App**, **Ubisoft Connect** e **Battle.net**.
  - **Perfis por jogo** persistidos em SQLite (migração **v5**, tabela `game_profiles`) com suporte a preferência oficial de GPU do Windows (`HKCU\Software\Microsoft\DirectX\UserGpuPreferences`), plano de energia preferido e anotações pessoais — sem nunca modificar executáveis de jogos ou sistemas anticheat.
  - **Planos de energia com restauração em 1 clique**: alternância segura via `powercfg /setactive` com validação estrita de GUID e memorização automática do plano anterior da sessão.
  - **Telemetria ao vivo e diagnóstico honesto de gargalos** (`src/shared/lib/bottleneck.ts`): análise baseada nas amostras reais recentes de CPU, GPU e RAM (`balanced`, `cpu-bound`, `gpu-bound`, `memory-pressure`, `insufficient-data`), sem estimativas fictícias de ganho de FPS.
- Suíte expandida para **60 testes automatizados** em 14 arquivos (`tests/gaming.test.ts`).

## [0.3.0] - 2026-12-04

### Adicionado
- **Gerenciador de Processos** (`src/core/processes/process-manager.ts`, tela *Processos*): listagem de processos ativos com PID, caminho, fabricante, CPU, RAM e lista de proteção contra encerramento de processos críticos do Windows e do próprio CoreShift.
- **Gerenciador de Serviços** (`src/core/services/service-manager.ts`, tela *Serviços*): inspeção de serviços do Windows com dependências, estado e inicialização, controle via `sc.exe` com confirmação explícita e lista rigorosa de serviços essenciais protegidos (Defender, Firewall, Windows Update, RPC, EventLog, etc.).
- **Gerenciador de Inicialização** (`src/core/windows-mgmt/startup-manager.ts`, tela *Inicialização*): listagem de `HKCU\Run`, `HKLM\Run` e pasta `Startup`, com alternância não destrutiva via `StartupApproved\Run` para itens do usuário.
- **Aplicativos e Debloat** (`src/core/windows-mgmt/apps-manager.ts`, telas *Aplicativos* e *Debloat*): diferencia Win32, Microsoft Store (Appx) e componentes protegidos (Microsoft Store, Defender/SecHealthUI, drivers, runtimes), exibe guia oficial de reinstalação e permite remoção seletiva de pacotes Appx não protegidos com confirmação.
- **Limpeza assistida segura** (`src/core/windows-mgmt/cleanup-manager.ts`, tela *Limpeza*): fluxo em 5 etapas (varredura, localização exata, espaço recuperável, riscos e confirmação explícita) restrito a temporários/caches seguros do usuário.
- Suíte expandida para 55 testes automatizados em 13 arquivos.

## [0.2.0] - 2026-12-03

### Adicionado
- **Módulo obrigatório de Backup, Snapshots e Restauração** (`src/core/backup/backup-service.ts`):
  - Captura automática de snapshot imutável em SQLite (`snapshots`) com integridade `SHA-256` antes de qualquer alteração no Registro (existência prévia, tipo e valor).
  - Reversão individual por otimização e restauração de snapshot em lote.
  - Comparação antes/depois contra o estado atual real do Registro com detecção de **alterações externas**.
  - Exportação e importação validada de backups `.json` com verificação de integridade `SHA-256` (nunca aplica automaticamente ao importar).
- **Aplicação segura e verificada de otimizações** (`src/core/optimization-engine/registry-writer.ts`, `engine.ts`):
  - Escrita controlada via `reg.exe add`/`delete` (`shell: false`, caminhos validados), verificação imediata pós-escrita e **rollback automático em caso de falha parcial**.
  - Confirmação explícita obrigatória tanto na interface quanto no schema IPC (`confirmed: true`) e bloqueio `REQUIRES_ADMIN` quando o item exige privilégios elevados.
- **Perfis predefinidos** (`src/optimizations/profiles.ts`): *Equilibrado*, *Gaming*, *Produtividade*, *Baixo consumo* e *Personalizado*, sempre carregando a simulação prévia para revisão sem aplicar automaticamente.
- **Módulo Privacidade** ativado no menu lateral, integrado ao motor de otimizações com backup e reversão.
- **Central de Confiabilidade do Windows** (aba em *Diagnóstico*, somente leitura via `Get-WinEvent`):
  - Consulta normalizada de falhas/travamentos de aplicativos (`Application Error 1000`, `Application Hang 1002`), reinicializações inesperadas (`Kernel-Power 41`, `EventLog 6008`, `BugCheck/WER 1001`) e hardware/armazenamento (`disk`, `Ntfs`, `storahci`, `stornvme`, `WHEA-Logger`).
  - Agrupamento de ocorrências repetidas, linha do tempo paginada, filtros por período/categoria/origem/busca e status individual das fontes consultadas (preservando operação quando uma fonte falha ou nega acesso).
  - Separação explícita entre fato observado, status de causalidade (`unknown`, `reported-faulting-component`, `needs-investigation`) e correlação temporal (nunca afirmando causa sem evidência).
  - Prévia editável e cópia/exportação de resumo (`.md`/`.txt`) com controles de privacidade (nome do computador e mensagens ocultos por padrão).
- **Inventário do PC e detecção de mudanças externas** (aba em *Diagnóstico*):
  - Migrações SQLite versionadas (`schema_migrations`, versão 2) criando `inventory_captures` separada da tabela `snapshots` do motor de otimização.
  - Capturas manuais reutilizando `HardwareCollector` e `powercfg /getactivescheme`, comparação entre duas capturas com intervalo exato entre observações, atribuição de origem externa vs. CoreShift e exclusão local.
  - Proteção contra falsos positivos de remoção em massa quando ocorre leitura parcial (`sectionHealth` / `unverifiedSections`).
- **Histórico de atualizações e drivers** (aba em *Diagnóstico*, modo inventário / somente leitura):
  - Consulta local via Windows Update Agent COM (`Microsoft.Update.Session`), `Win32_QuickFixEngineering` e `Win32_PnPSignedDriver` em `scripts/powershell/updates-drivers.ps1`.
  - Lista cronológica de atualizações (KBs e resultados de instalação) com link oficial `support.microsoft.com` validado contra a allowlist externa.
  - Inventário de drivers (dispositivo, classe, fabricante/provedor, versão, data, INF e assinatura) com comparação de versões entre capturas de inventário salvas.
  - Cruzamento entre datas de instalação e linha do tempo de falhas rotulado estritamente como *proximidade temporal* (sem afirmar causalidade).
- **Histórico de bateria e suspensão** (módulo *Energia* ativado em modo leitura):
  - Migração SQLite v3 (`battery_samples`) para histórico de tendência de saúde e detecção de troca de bateria.
  - Consulta somente leitura via `Win32_Battery`, `root/wmi` (`BatteryStaticData`, `BatteryFullChargedCapacity`, `BatteryCycleCount`, `BatteryStatus`) e eventos `Kernel-Power` (42/107/506/507) / `Power-Troubleshooter` (1) em `scripts/powershell/battery-sleep.ps1`.
  - Tratamento separado para desktops sem bateria, dados ausentes, zero inválido e troca de bateria; percentuais de desgaste exibidos apenas quando todas as leituras necessárias são válidas.
  - Pareamento de sessões de suspensão/retomada (S3 e Modern Standby) com extração de fonte de ativação (`pt-BR` e `en-US`).
- **Alertas locais configuráveis** (aba *Alertas locais* em *Diagnóstico*, integrado à bandeja e *Configurações*):
  - Migração SQLite v4 (`alert_rules` e `alert_events`, com retenção de 500 eventos).
  - Motor determinístico (`AlertEvaluator` + `AlertsService`) reaproveitando as amostras do `SystemMonitor` para regras de RAM, CPU, espaço livre em disco, temperatura ACPI e repetição de falhas do Windows em 24h.
  - Duração mínima contínua (evita disparos por picos isolados), cooldown entre repetições, detecção de recuperação (`resolved`) e estado explícito de `sensor-unavailable` quando não há leitura.
  - Ativação explícita de notificações em segundo plano (`backgroundAlertsEnabled: false` por padrão), sincronizada entre *Diagnóstico > Alertas locais*, *Configurações* e o menu da bandeja do sistema.
- **Verificação das proteções do PC** (aba *Proteções do PC* em *Diagnóstico*, somente leitura):
  - Consulta estado de Secure Boot, TPM, Criptografia de disco (BitLocker), Firewall do Windows e Proteção do Windows (Microsoft Defender) via `scripts/powershell/protections-check.ps1`.
  - Distingue `Habilitado`, `Desabilitado`, `Recurso ausente`, `Sem permissão` e `Consulta indisponível` — ausência de permissão nunca aparece como proteção desabilitada.
  - Exclui chaves de recuperação, credenciais e segredos; oferece acesso seguro às páginas oficiais do Windows Settings por allowlist fechada (`protections:open-settings`).
- **Pacote de suporte com prévia e ocultação de dados** (aba *Pacote de suporte* em *Diagnóstico*):
  - Reúne sob escolha do usuário: versão do CoreShift, informações do sistema, erros/avisos recentes, eventos de confiabilidade e comparação de inventário no intervalo selecionado (`1d` a `30d`).
  - Motor de ocultação ativo por padrão aplicado de forma idêntica a `report.md`, `bundle.json` e `logs.txt`, removendo nomes de usuário, identificadores do dispositivo, IPs/MACs, caminhos pessoais, argumentos de processos e possíveis segredos/tokens/chaves.
  - Prévia ao vivo por arquivo, cópia rápida e exportação estritamente local em pasta escolhida pelo usuário.
- **Perfil de desempenho do próprio CoreShift** (integrado em *Configurações*):
  - `SelfProfiler` estendendo `app:resource-usage` (`app:self-profile`, `app:self-profile-reset`) com medição separada de processo principal vs. auxiliares, histórico com retenção limitada (`240` amostras / `120` registros de duração) e detecção de coletas que excedem o intervalo configurado.
  - Suspensão automática de coletas visuais em `SystemMonitor` quando a janela está minimizada/oculta sem alertas em segundo plano, e redução de frequência (>= 5s) quando alertas em segundo plano estão autorizados.
  - Comparação **Janela aberta vs. Minimizada/Oculta** indicando duração medida e configuração usada, sem extrapolar para outros dispositivos.
- Suíte de testes expandida para 46 testes unitários em 11 arquivos.

## [0.1.0] - 2026-12-03

### Adicionado
- Fundação do aplicativo desktop **CoreShift** (Electron 45, React 19, TypeScript, Vite 8, Tailwind CSS 4, Zustand, Recharts, Zod).
- Arquitetura de segurança: `contextIsolation`, `sandbox`, `nodeIntegration: false`, protocolo customizado `app://coreshift`, CSP estrita, validação de origem e parâmetros IPC, Electron Fuses (`runAsNode: false`, integridade ASAR) e registro fechado de scripts PowerShell somente leitura.
- Coleta real de inventário de hardware e sistema (Windows, edição/build, LTSC, CPU, GPU com leitura de VRAM > 4 GB, placa-mãe, BIOS/UEFI, módulos de RAM, discos físicos SSD/HDD/NVMe, volumes e monitores).
- Monitoramento em tempo real de CPU (total e por núcleo), frequência, RAM, GPU (WDDM), disco, rede, processos/threads, zona térmica ACPI (quando disponível) e tempo de atividade.
- Interface desktop com tema escuro padrão, tema claro opcional, cor de destaque configurável e barra lateral recolhível com os 21 módulos planejados.
- Motor declarativo de otimização com 12 itens documentados, detecção real de estado via `reg.exe query` e simulação completa antes/depois (aplicação real bloqueada até v0.2.0).
- Persistência local em SQLite (`node:sqlite`) para logs e histórico de operações, e `settings.json` com gravação atômica.
- Ícone na bandeja do sistema, inicialização opcional com o Windows e instalador NSIS (`.exe`) para Windows x64 com hash SHA-256.
- Suíte inicial de testes automatizados (Vitest) e documentação técnica completa.
