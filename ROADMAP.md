# Roadmap — CoreShift

## Versão 0.1.0 — Fundação (Concluída)
- [x] Arquitetura modular (Electron 45, React 19, TypeScript, Vite 8, Tailwind CSS 4)
- [x] Segurança obrigatória (Context Isolation, Sandbox, CSP, protocolo `app://coreshift`, Electron Fuses, validação Zod de IPC)
- [x] Identidade visual profissional (tema escuro padrão, tema claro opcional, cor de destaque configurável)
- [x] Navegação lateral recolhível com os 21 módulos (indisponíveis claramente identificados)
- [x] Dashboard principal com inventário real de hardware e Windows
- [x] Monitoramento real de CPU (total e por núcleo), RAM, GPU (WDDM), disco e rede com gráficos Recharts
- [x] Páginas reais de Processador, Placa de vídeo, Memória RAM, Armazenamento, Histórico/Logs e Configurações
- [x] Estrutura inicial do motor de otimização com catálogo documentado, detecção real e simulação
- [x] SQLite local (`node:sqlite`) para logs e histórico de operações
- [x] Testes automatizados (Vitest), documentação completa e primeiro instalador NSIS `.exe`

## Incrementos Complementares — Confiabilidade e Diagnóstico Proativo
*(Executados de forma independente, sem substituir Backup e Restauração da v0.2.0 nem antecipar escritas no Windows)*

- [x] **A. Central de confiabilidade do Windows** (linha do tempo, agrupamento, filtros, correlações temporais e exportação com prévia — entregue em *Diagnóstico*)
- [x] **B. Inventário do PC e detecção de mudanças externas** (migração SQLite v2 separada de snapshots, capturas manuais, diff e proteção contra leitura parcial — entregue em *Diagnóstico*)
- [x] **D. Histórico de atualizações e drivers** (KBs, drivers, comparação entre capturas e proximidade temporal com falhas — entregue em *Diagnóstico*)
- [x] **C. Histórico de bateria e suspensão** (desgaste, ciclos, tendências SQLite v3, suspensões/retomadas, fontes de ativação e tratamento explícito em desktops — entregue em *Energia*)
- [x] **E. Alertas locais configuráveis** (regras persistentes com duração mínima, cooldown, recuperação, sensor indisponível e ativação explícita em segundo plano — entregue em *Diagnóstico > Alertas locais*, *Configurações* e bandeja)
- [x] **F. Verificação das proteções do PC** (Secure Boot, TPM, criptografia de disco, firewall e proteção do Windows em modo leitura — entregue em *Diagnóstico > Proteções do PC*)
- [x] **G. Pacote de suporte com prévia e ocultação de dados** (prévia por arquivo, ocultação uniforme em Markdown/JSON/logs e exportação local — entregue em *Diagnóstico > Pacote de suporte*)
- [x] **H. Perfil de desempenho do próprio CoreShift** (histórico de `app:resource-usage`, processo principal vs. auxiliares, duração de coletas, suspensão de coletas visuais com janela oculta e retenção — entregue em *Configurações*)

## Versão 0.2.0 — Backup, Restauração e Motor de Otimização (Concluída)
- [x] Módulo completo de Backup e Restauração (snapshots SQLite com SHA-256, registro completo de estado antes da mudança, reversão individual e em lote, comparação com detecção de alterações externas, exportação/importação validada)
- [x] Liberação da aplicação real de otimizações seguras com verificação pós-aplicação e rollback automático em falha parcial
- [x] Detecção e bloqueio explícito (`REQUIRES_ADMIN`) para itens que exigem privilégios elevados
- [x] Perfis predefinidos (Equilibrado, Gaming, Produtividade, Baixo consumo, Personalizado) com revisão obrigatória via simulação
- [x] Módulo dedicado de Privacidade integrado ao motor de otimizações e backup

## Versão 0.3.0 — Gerenciamento do Windows (Concluída)
- [x] Processos (PID, caminho, fabricante, RAM/CPU e proteção de processos críticos)
- [x] Serviços (inspeção de dependências, lista de proteção de serviços essenciais e controle seguro via `sc.exe`)
- [x] Inicialização (aplicativos `HKCU\Run`, `HKLM\Run`, pasta `Startup` e alternância oficial via `StartupApproved\Run`)
- [x] Aplicativos instalados e Debloat seletivo com lista de proteção e guia oficial de reinstalação
- [x] Limpeza assistida de temporários e caches seguros do usuário com fluxo de 5 etapas e confirmação prévia

## Versão 0.4.0 — Modo Gaming e Planos de Energia (Concluída)
- [x] Modo Gaming (detecção Steam, Epic, Xbox, GOG, EA App, Ubisoft Connect, Battle.net; perfis por jogo em SQLite v5; preferência oficial de GPU via DirectX UserGpuPreferences; diagnóstico honesto de gargalos)
- [x] Troca reversível de planos de energia do Windows (`powercfg`) com restauração em 1 clique do plano anterior da sessão
- [ ] *(Opcional / Futuro)* Agente nativo opcional (.NET / LibreHardwareMonitor ou APIs NVML/ADL/IGCL) para sensores detalhados de temperatura, clocks e fan speed

## Versão 0.5.0 — Rede, Ferramentas e Benchmarks (Concluída)
- [x] Rede e internet (adaptadores, IP, DNS, latência, jitter, perda de pacotes, limpeza de cache DNS e exportação com redação)
- [x] Ferramentas do sistema (atalhos oficiais, verificação de TRIM, SFC/DISM somente leitura e orientação segura de BIOS/XMP/EXPO/Resizable BAR)
- [x] Benchmarks controlados (CPU single/multi-thread, memória RAM e armazenamento sequencial) com histórico SQLite v6 e comparação antes/depois

## Versão 0.6.0 — Infraestrutura e Polimento (Concluída)
- [x] Pipeline completo de CI e releases reproduzíveis (`.github/workflows/ci.yml`, `release.yml`, `scripts/verify-release.mjs` com validação SHA-256)
- [x] Testes de integração e contratos estruturais (21/21 rotas, cobertura 100% IPC, migrações SQLite v1..v6 e integridade de release)
- [x] Otimização de bundle, memória e resiliência (`React.lazy` + `<Suspense>`, code-splitting de vendors e `ErrorBoundary` por rota)

## Versão 1.0.0 — Primeira versão estável (Concluída)
- [x] Todos os 21 módulos implementados, ativos e cobertos por testes automatizados (73 testes em 17 arquivos)
- [x] Auditoria final de segurança, Fuses, scripts somente leitura, contratos IPC e recuperação (`tests/release-audit.test.ts`, `docs/RELEASE-CHECKLIST-1.0.0.md`)
- [x] Release estável empacotada (`CoreShift-Setup-1.0.0-x64.exe`) com integridade verificada via `SHA256SUMS.txt` *(assinatura digital EV/OV opcional quando certificado for configurado)*
