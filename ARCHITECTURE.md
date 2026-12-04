# Arquitetura — CoreShift

## 1. Visão geral

O CoreShift segue uma separação estrita em quatro camadas:

1. **`src/main/` (Processo Principal Electron)**: ciclo de vida da janela, bandeja do sistema, protocolo customizado `app://coreshift`, cabeçalhos CSP, validação de origem IPC e orquestração dos serviços.
2. **`src/preload/` (Ponte isolada)**: expõe `window.coreshift` via `contextBridge` com métodos tipados para a lista fechada de canais IPC.
3. **`src/renderer/` (Interface React + TypeScript + Tailwind CSS + Recharts + Zustand)**: renderização sem acesso ao Node.js, sem execução de comandos e sem lógica de escrita no sistema.
4. **`src/core/` e `src/optimizations/` (Núcleo independente da UI)**: coleta de hardware, monitoramento em tempo real, motor declarativo de otimização, armazenamento SQLite/JSON e camada de segurança.

## 2. Decisões arquiteturais (ADRs)

### ADR-001 — `node:sqlite` nativo em vez de `better-sqlite3`
- **Decisão**: Utilizar o módulo nativo `node:sqlite` (`DatabaseSync`), presente no Node.js 24 embarcado no Electron 45.
- **Justificativa**: Elimina a necessidade de compilação C++/node-gyp/electron-rebuild por arquitetura, reduz o tamanho do instalador e diminui a superfície de falhas em CI/CD, mantendo SQLite 3.54+ com modo WAL.

### ADR-002 — Protocolo customizado `app://coreshift` em produção
- **Decisão**: Servir os ativos do renderer via `protocol.handle('app', ...)` com verificação contra path traversal, mantendo o Electron Fuse `grantFileProtocolExtraPrivileges: false`.
- **Justificativa**: Segue as recomendações oficiais de segurança do Electron e permite validação estrita de origem (`app://coreshift`) em todo handler IPC.

### ADR-003 — Registro fechado de scripts PowerShell embutidos no bundle
- **Decisão**: Os scripts em `scripts/powershell/*.ps1` são importados como texto em tempo de compilação (`?raw`) no processo principal e protegidos pela integridade do `app.asar` (`enableEmbeddedAsarIntegrityValidation: true`, `onlyLoadAppFromAsar: true`).
- **Justificativa**: Impede adulteração de scripts soltos em disco e garante que o renderer nunca possa solicitar execução de comandos arbitrários.

### ADR-004 — Monitoramento híbrido (Node `os` + Amostrador CIM persistente)
- **Decisão**: CPU (total e por núcleo), RAM e uptime são calculados diretamente no processo principal via `os.cpus()`/`os.totalmem()`/`os.freemem()` (custo mínimo). Métricas adicionais do Windows (frequência da CPU, memória comprometida, disco, rede, GPU WDDM, contagem de processos/threads e zona térmica ACPI) são coletadas por um único processo PowerShell persistente em segundo plano (`perf-sampler.ps1`).
- **Justificativa**: Evita criar um novo processo PowerShell a cada segundo, reduzindo drasticamente o consumo de CPU e memória.

### ADR-005 — Bloqueio de aplicação real na v0.1.0
- **Decisão**: O método `OptimizationEngine.apply()` lança `APPLY_DISABLED_IN_V01` na v0.1.0.
- **Justificativa**: Cumpre o requisito arquitetural de entregar o módulo completo de Backup, Snapshots e Restauração (v0.2.0) antes de qualquer alteração real no sistema do usuário.

### ADR-006 — Referência arquitetural do Virtual Deck
- **Aproveitado**: `requestSingleInstanceLock`, salvamento atômico de `settings.json` (`.tmp` + `rename`), bandeja do sistema com menu contextual, inicialização opcional com argumento `--startup` e instalador NSIS não-oneClick com escolha de diretório e preservação de dados do usuário.
- **Evoluído**: Migração completa para TypeScript estrito, `electron-vite`, isolamento rigoroso (`sandbox: true`), validação Zod de IPC, Electron Fuses e SQLite local.

### ADR-007 — Migrações SQLite versionadas e separação entre Inventário e Snapshots
- **Decisão**: Introduzir tabela `schema_migrations` em `CoreDatabase` (versão atual: `2`) e armazenar capturas de inventário em `inventory_captures`, completamente separada de `snapshots` (reservada para reversão de otimizações na v0.2.0).
- **Justificativa**: Evita acoplar histórico de diagnóstico/mudanças externas ao ciclo de rollback do motor de otimização e garante evolução segura do banco sem perda de dados entre versões.

### ADR-008 — Fontes somente leitura e epistemologia na Central de Confiabilidade
- **Decisão**: Consultar o Windows Event Log exclusivamente via `Get-WinEvent -FilterHashtable` em script embutido (`scripts/powershell/reliability-events.ps1`), tratando falhas por fonte individualmente e separando fato observado, status de causalidade e correlação temporal.
- **Justificativa**: Garante transparência técnica (por exemplo, `Kernel-Power 41` comprova desligamento irregular sem inventar causa) e preserva a interface mesmo quando alguma fonte está indisponível ou exige privilégios adicionais.
