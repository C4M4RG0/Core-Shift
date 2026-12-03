# Status do Projeto — CoreShift

> **Última atualização**: 2026-12-03  
> **Versão atual**: `0.1.0` (Fundação concluída)  
> **Branch**: `main`

Este documento permite que outro engenheiro ou agente de IA retome o desenvolvimento imediatamente sem reconstruir o histórico completo da conversa.

## 1. Concluído na v0.1.0

- **Estrutura e build**: repositório Git independente em `f:\Teste\coreshift`, `electron-vite 6`, `Vite 8`, `Electron 45.6.1`, `React 19.3`, `TypeScript 7.0.2`, `Tailwind CSS 4.3`, `Zustand 5`, `Recharts 3`, `Zod 4`, `Vitest 5`.
- **Segurança**:
  - `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`, `webSecurity: true`, `devTools` desativado em produção.
  - Protocolo customizado `app://coreshift` com proteção contra path traversal.
  - CSP estrita via `session.defaultSession.webRequest.onHeadersReceived`.
  - Lista fechada de canais IPC (`src/shared/constants/ipc-channels.ts`) com validação de origem (`validateIpcSender`) e Zod `.strict()`.
  - Execução de sistema restrita a `powershell.exe`, `reg.exe` e `powercfg.exe` em `%SystemRoot%\System32` com `shell: false`, timeout e scripts PowerShell embutidos no ASAR.
  - Electron Fuses ativados no `electron-builder.yml` (`runAsNode: false`, `enableEmbeddedAsarIntegrityValidation: true`, `onlyLoadAppFromAsar: true`, `grantFileProtocolExtraPrivileges: false`).
- **Hardware e monitoramento real**:
  - Inventário via `scripts/powershell/hardware-info.ps1` + fallback Node `os` + displays via Electron `screen`.
  - Monitoramento híbrido (`os.cpus`/`os.totalmem`/`os.freemem` + amostrador persistente `scripts/powershell/perf-sampler.ps1`).
  - Detalhes de memória (`memory-details.ps1`) e plano de energia ativo (`powercfg /getactivescheme`).
- **Motor de otimização (somente leitura e simulação)**:
  - 12 definições documentadas em `src/optimizations/catalog.ts`.
  - `OptimizationEngine` com verificação de compatibilidade, detecção real via `reg.exe query`, simulação antes/depois e bloqueio explícito de `apply()`.
- **Armazenamento**:
  - SQLite nativo (`node:sqlite`, SQLite 3.54) em `%APPDATA%\CoreShift\coreshift.sqlite` com tabelas `logs`, `operations` e `snapshots` (preparada para v0.2.0).
  - `settings.json` com gravação atômica.
- **Interface**:
  - Tema escuro padrão, tema claro opcional, cor de destaque configurável, menu lateral recolhível com os 21 módulos.
  - Telas funcionais: Visão geral, Otimizações (detecção + simulação), Processador, Placa de vídeo, Memória RAM, Armazenamento, Histórico e restauração (logs/operações), Configurações.
  - Telas não implementadas identificadas com transparência (sem dados fictícios).
- **Distribuição**:
  - Ícones gerados (`build/make-icon.mjs`), instalador NSIS `.exe` (`electron-builder.yml`), checksums SHA-256 (`scripts/checksums.mjs`) e workflow CI (`.github/workflows/ci.yml`).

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
