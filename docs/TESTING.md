# Procedimentos de Testes — CoreShift

## 1. Testes automatizados (Vitest)

```powershell
npm test
```

Cobertura atual (v0.1.0):
- **`tests/security.test.ts`**: resolução de binários em `System32`, validação de argumentos, origens IPC confiáveis, allowlist de URLs externas, prevenção de path traversal em `app://coreshift`, CSP de produção, schemas Zod `.strict()` e auditoria estática garantindo que todos os scripts PowerShell da v0.1.0 são somente leitura.
- **`tests/optimization-engine.test.ts`**: integridade do catálogo, parser de `reg.exe query`, detecção de estados (`applied`, `not-applied`, `partial`, `incompatible`), simulação em lote com estratégias de reversão (`restore-value`, `delete-value`), detecção de conflitos e bloqueio obrigatório de `apply()`.
- **`tests/storage-and-monitor.test.ts`**: persistência atômica e recuperação de `settings.json`, operações e logs em SQLite nativo (`:memory:`), cálculo de utilização de CPU por núcleo e parser de plano de energia/build do Windows.
- **`tests/reliability.test.ts`**: deduplicação de eventos repetidos, agrupamento de ocorrências, epistemologia sem causalidade inventada (Kernel-Power 41 / correlação temporal), resiliência a fontes indisponíveis e controle de privacidade na prévia de exportação.
- **`tests/inventory.test.ts`**: migrações SQLite versionadas (`v2`), separação de `inventory_captures`, detecção de mudanças conhecidas entre duas capturas, exclusão local e proteção contra falsos positivos de remoção em massa durante leitura parcial.
- **`tests/updates-drivers.test.ts`**: funcionamento offline sem catálogo externo, deduplicação WUA/QFE, validação de URL oficial na allowlist, comparação de versões de drivers e proximidade temporal com falhas sem inferência indevida de causalidade.
- **`tests/battery-sleep.test.ts`**: tratamento separado de desktop sem bateria, zero inválido, dados ausentes e troca de bateria, cálculo de desgaste apenas com leituras válidas, extração de fonte de ativação (`pt-BR`/`en-US`), pareamento de sessões de suspensão e migração SQLite v3.
- **`tests/alerts.test.ts`**: picos curtos ignorados, condições persistentes com evidência de medições, cooldown na repetição, recuperação (`resolved`), tratamento de sensor indisponível e migração SQLite v4.
- **`tests/protections.test.ts`**: distinção entre habilitado/desabilitado/ausente/sem permissão/indisponível, sanitização de chaves de recuperação, allowlist de URIs do Windows Settings e auditoria estática somente leitura de `protections-check.ps1`.
- **`tests/support-bundle.test.ts`**: validação sintética garantindo que nomes de usuário, identificadores do dispositivo, caminhos pessoais, IPs/MACs, argumentos e tokens/segredos ficam fora de `report.md`, `bundle.json` e `logs.txt` no pacote padrão.
- **`tests/self-profile.test.ts`**: separação de processo principal vs. auxiliares, comparação janela aberta vs. oculta com duração e configuração, limites de retenção, detecção de coletas acima do intervalo e suspensão/redução no `SystemMonitor`.
- **`tests/backup-and-apply.test.ts`**: snapshots SHA-256, aplicação verificada, reversão individual/lote, rollback automático em falha parcial, detecção de alterações externas e importação validada (100% em memória).
- **`tests/management.test.ts`**: listas de proteção de processos, serviços, inicialização e Debloat, e limpeza assistida em diretório temporário isolado.
- **`tests/gaming.test.ts`**: análise de gargalos (`analyzeBottleneck`), parser de preferência oficial de GPU, persistência de perfis por jogo em SQLite v5 + mock de `UserGpuPreferences`, rejeição de GUID inválido em `powercfg` e auditoria estática somente leitura de `games-detect.ps1`.
- **`tests/v050.test.ts`**: parser de `ping.exe` (`pt-BR`/`en-US`, latência/jitter/perda), validação de destino e redação de exportação de rede, parser de TRIM (`fsutil`), execução controlada de benchmarks (CPU, RAM, Disco) com persistência SQLite v6 e auditoria somente leitura de `network-info.ps1`.
- **`tests/integration.test.ts`**: integridade dos 21 módulos ativos, cobertura 100% dos canais `IPC_INVOKE` em `register.ts`, idempotência de migrações SQLite v1..v6 e validação de `SHA256SUMS.txt` via `verifyReleaseDir`.
- **`tests/release-audit.test.ts`**: auditoria final de v1.0.0 garantindo zero flags inseguras em `src/`, 100% dos scripts `.ps1` registrados e somente leitura, e todos os Electron Fuses obrigatórios em `electron-builder.yml`.
- **`tests/essentials-installer.test.ts`**: adaptador WinGet simulado cobrindo catálogo fechado (exclusão de WinRAR, Chrome e VLC), ausência do WinGet, pacote já instalado, ID fora do catálogo, falta de confirmação, fila simultânea duplicada, falha seguida do próximo item, interrupção após o item atual, resultado inconclusivo e parser de progresso real.
- **`tests/gpu-drivers.test.ts`**: adaptadores simulados cobrindo normalização PCI/WDDM, AMD com Adrenalin (driver+software + SHA-256 + Authenticode), NVIDIA com NVIDIA App (abrir app + driver separado + já atualizado), placas antigas AMD/NVIDIA, notebook híbrido OEM, modelo ambíguo, bloqueio de instalador sem assinatura válida e reconciliação de atualização pendente após reinicialização (SQLite v7).

## 2. Verificação de tipos e compilação

```powershell
npm run typecheck
npm run build
```

## 3. Teste funcional do aplicativo empacotado

- Executar o aplicativo compilado (`electron .` ou executável em `release/0.1.0/win-unpacked/CoreShift.exe`) sem modificar o sistema.
- Verificar:
  1. Dashboard exibindo inventário real (SO, CPU, GPU, RAM, discos, volumes, monitores).
  2. Gráficos em tempo real atualizando no intervalo configurado.
  3. Detecção e simulação na aba **Otimizações** sem alterar nenhuma chave do Registro.
  4. Módulos não implementados claramente sinalizados como indisponíveis.
  5. Logs e operações persistidos na aba **Histórico e restauração**.
  6. Consumo de CPU/RAM do próprio aplicativo na aba **Configurações**.

## 4. Política para testes destrutivos (v0.2.0+)

Testes que alterem Registro, serviços ou arquivos do Windows **nunca** devem ser executados diretamente na máquina de desenvolvimento. Utilize mocks em testes unitários ou máquinas virtuais descartáveis (Windows 10 / Windows 11 / Windows 11 LTSC).
