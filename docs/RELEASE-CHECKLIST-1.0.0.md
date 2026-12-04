# Checklist de Release — CoreShift v1.0.0

Data: 2026-12-04

## 1. Segurança e Isolamento
- [x] `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`, `webSecurity: true` verificados em `src/` (`tests/release-audit.test.ts`).
- [x] Zero ocorrências de `shell: true` em toda a base de código.
- [x] Protocolo customizado `app://coreshift` com proteção contra path traversal e CSP estrita (`tests/security.test.ts`).
- [x] Lista fechada de canais IPC (`IPC_INVOKE`) com validação Zod `.strict()` e 100% de cobertura de handlers (`tests/integration.test.ts`).
- [x] Todos os scripts em `scripts/powershell/*.ps1` registrados em `POWERSHELL_SCRIPTS` e auditados como estritamente somente leitura.
- [x] Electron Fuses obrigatórios ativos em `electron-builder.yml` (`asar`, `runAsNode: false`, `onlyLoadAppFromAsar: true`, `enableEmbeddedAsarIntegrityValidation: true`, `requestedExecutionLevel: asInvoker`).

## 2. Integridade Funcional e Recuperação
- [x] Todos os **21 módulos** do menu lateral ativos e navegáveis com `React.lazy` + `ErrorBoundary` por rota.
- [x] Motor de otimização com backup obrigatório `SHA-256`, confirmação explícita, verificação pós-escrita e rollback automático em falha parcial.
- [x] Migrações SQLite `v1` → `v6` validadas e idempotentes.
- [x] Nenhum valor de hardware/sensor inventado (`null` exibido como *"Não disponível"*).
- [x] Nenhuma modificação em sistemas anticheat ou arquivos protegidos de jogos.

## 3. Qualidade, Build e Artefatos
- [x] `npm run typecheck` sem erros (TypeScript 7).
- [x] `npm test` com **73/73 testes passando** em 17 arquivos.
- [x] `npm run build` com code-splitting (`index-*.js` ~34 kB, 0 warnings).
- [x] Instalador NSIS `release/1.0.0/CoreShift-Setup-1.0.0-x64.exe` empacotado com Fuses aplicados.
- [x] `SHA256SUMS.txt` gerado e validado por `npm run verify:release`.
- [x] Smoke test de inicialização do binário empacotado `CoreShift.exe`.

## 4. Observações Transparentes
- **Assinatura digital (Code Signing)**: o instalador `1.0.0` ainda não foi assinado com certificado EV/OV (pois não há certificado configurado no ambiente local). Caso um certificado seja adicionado ao CI/ambiente no futuro, o `electron-builder` já está preparado com `signAndEditExecutable: true`.
- **Validação multi-SO**: validado em Windows 11 x64 real; testes em Windows 10 e Windows 11 LTSC podem ser executados em VMs descartáveis usando o mesmo instalador verificado.
