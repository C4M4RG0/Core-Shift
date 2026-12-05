# Projeto Técnico — Deep Clean no CoreShift

> **Etapa:** Etapa 1 — Projeto técnico e arquitetura (somente documentação)  
> **Data:** 2026-12-05  
> **Base:** CoreShift `v1.7.0` (`64fbbf8`) + auditoria [DEEP-CLEAN-AUDIT.md](./DEEP-CLEAN-AUDIT.md)

---

## 1. Visão Arquitetural e Justificativa de Stack

### 1.1 Prioridade por Electron / TypeScript integrado aos serviços existentes

O módulo **Deep Clean** será construído integralmente em **TypeScript no processo principal do Electron** (`src/core/deep-clean/`), integrado à área **Limpeza** existente e reutilizando:
- `CleanupManager` (como consumidor/fachada compatível para `MaintenanceService.clean-temp`);
- `CoreDatabase` (`node:sqlite` nativo — ADR-001, evoluindo para **schema v9** na Etapa 3 para histórico de sessões e quarentena);
- `AppLogger`, `validateIpcSender` (`app://coreshift`), `IPC_INVOKE`/`IPC_EVENTS` e validação Zod estrita (`src/shared/schemas/ipc.ts`);
- `runBinary` sem shell (para utilitários oficiais do Windows como `dism.exe` na Etapa 4.1).

**Justificativa contra agente nativo / dependências externas na Etapa 2:**
- O Node.js 24 embarcado no Electron 45 oferece `node:fs/promises` (`opendir`, `lstat`, `stat`, `open`, `unlink`, `rm`), `node:crypto` (SHA-256 / BLAKE2b nativo em C++ via OpenSSL) e `worker_threads` para manter o event loop do processo principal 100% responsivo.
- Evita adicionar compilação C++/Rust (`node-gyp`, `cargo`, `electron-rebuild`), mantendo o tempo de build de ~2s e o instalador NSIS auditável sem novos binários.
- **Exceção documentada para Etapa 3 / Etapa 5**: caso testes em VM demonstrem limitação do `node:fs` para:
  1. **Validação atômica por handle Win32 contra TOCTOU** (`CreateFileW` + `FILE_FLAG_OPEN_REPARSE_POINT` + `GetFinalPathNameByHandleW` + `FILE_DISPOSITION_INFO`), ou
  2. **Leitura de tamanho alocado em disco** (`GetCompressedFileSizeW`) para arquivos esparsos e comprimidos NTFS em volumes com milhares de itens,
  avaliaremos um **micro-helper auditável** (ou script/chamada Win32 isolada e assinada) somente após medir a limitação real, com ADR própria. Na Etapa 2, utilizamos `lstat({ bigint: true })` (que expõe `ino`, `dev`, `nlink`, `size`, `mtimeMs` e `isSymbolicLink()`), reportando `allocatedBytes: null` e explicando claramente quando o volume/API não fornecer alocação exata.

### 1.2 Componentes do Núcleo (`src/core/deep-clean/`)

```mermaid
flowchart TD
  UI[Renderer: CleanupPage / DeepCleanView] -->|IPC sessionId / candidateIds| IPC[register.ts + Zod]
  IPC --> CTRL[DeepCleanSessionController]
  CTRL --> CAT[RuleCatalogRegistry — versionado]
  CTRL --> DET[AppDetector — somente leitura]
  CTRL --> EXP[PathExpander — raízes fechadas]
  CTRL --> ENUM[SafeFileEnumerator — cancelável + throttling]
  ENUM --> DEDUP[CandidateDeduplicator + RiskClassifier]
  DEDUP --> PLAN[ImmutableExecutionPlan — Etapa 3]
  PLAN --> EXEC[SafeExecutor + QuarantineManager — Etapa 3]
  EXEC --> DB[(CoreDatabase SQLite v9)]
```

1. **`DeepCleanSessionController`**: gerencia sessões de varredura (`sessionId`, `AbortController`, progresso incremental, status `running | completed | partial | cancelled | failed`, paginação de candidatos em memória com limite seguro).
2. **`RuleCatalogRegistry`**: catálogo versionado (`catalogVersion: '1.0.0'`) de regras declarativas tipadas (`DeepCleanRule`). Na Etapa 4.5, aceita catálogos externos opcionais (ex.: subconjunto Winapp2) em namespace separado e desativados por padrão.
3. **`AppDetector`**: verifica condições de detecção (`DetectFile` / presença de pasta ou executável) antes de ativar regras específicas de aplicativos.
4. **`PathExpander`**: expande somente variáveis permitidas (`%TEMP%`, `%LOCALAPPDATA%`, `%APPDATA%`, `%LOCALLOW%`, `%SystemRoot%`, `%ProgramData%`, `%USERPROFILE%`), normaliza caminhos longos (`\\?\` quando >240 chars) e valida estritamente que toda expansão permanece dentro de `allowedRoots`.
5. **`SafeFileEnumerator`**: travessia assíncrona com `opendir`, orçamento de concorrência/I/O (lotes com `setImmediate` yield para não travar UI/CPU), detecção de reparse points (`lstat().isSymbolicLink()`), rastreamento de `(dev, ino)` para evitar contagem duplicada de hard links e contabilização separada de inacessíveis (`EACCES`/`EPERM`/`EBUSY`).
6. **`CandidateDeduplicator` & `RiskClassifier`**: se duas regras casarem o mesmo arquivo canônico, mantém apenas uma entrada (priorizando a regra mais específica e registrando `matchedRuleIds`), evitando inflar a estimativa de espaço recuperável.
7. **`ImmutableExecutionPlan` & `QuarantineManager` (Etapa 3)**: congela `(path, dev, ino, size, mtimeMs, ruleId)` no momento da aprovação; na execução, revalida identidade + cadeia de diretórios sem symlinks; move para quarentena com retenção configurável quando suportado, ou exige confirmação separada para exclusão irreversível.

---

## 2. Contratos de Dados (TypeScript)

```ts
export type DeepCleanRisk = 'safe' | 'moderate' | 'advanced' | 'protected';

export type DeepCleanCategoryId =
  | 'windows-temp'
  | 'windows-diagnostics'
  | 'windows-caches'
  | 'windows-update'
  | 'browsers'
  | 'gpu-shaders'
  | 'games'
  | 'apps-dev'
  | 'external-catalog';

export type DeepCleanRecoveryMode =
  | 'quarantine-supported'
  | 'auto-regenerated-cache'
  | 'irreversible-confirm-required';

export interface DeepCleanRule {
  id: string;                        // ex.: 'core.temp.user'
  name: string;
  description: string;
  category: DeepCleanCategoryId;
  origin: 'coreshift-native' | 'external-winapp2';
  license: string;                   // ex.: 'CoreShift-Internal' | 'CC-BY-SA-4.0'
  version: string;                   // ex.: '1.0.0'
  validationState: 'verified' | 'experimental';
  detectConditions: string[];        // caminhos que devem existir (vazio = sempre aplicável)
  compatibility: {
    os: Array<'win10' | 'win11'>;
    minBuild?: number;
  };
  allowedRoots: string[];            // raízes simbólicas fechadas (ex.: '%TEMP%')
  includePatterns: string[];         // globs permitidos (ex.: '**', 'thumbcache_*.db')
  excludePatterns: string[];         // globs/subpastas proibidas
  minAgeHours?: number;              // ex.: 24h para evitar arquivos recém-criados em uso
  requiresAdmin: boolean;
  risk: DeepCleanRisk;
  sideEffects: string;
  recoveryMode: DeepCleanRecoveryMode;
  recoveryNote: string;
  maxDepth?: number;                 // padrão seguro (ex.: 12)
}

export interface DeepCleanCandidate {
  candidateId: string;               // ID opaco da sessão (renderer nunca envia path)
  ruleId: string;
  matchedRuleIds: string[];          // quando múltiplas regras sobrepostas casam
  category: DeepCleanCategoryId;
  risk: DeepCleanRisk;
  relativePath: string;              // relativo à raiz da regra
  fullPath: string;                  // apenas para exibição/prévia (redigido na exportação)
  fileName: string;
  logicalBytes: number;
  estimatedReclaimableBytes: number; // considera hard links (0 se mesmo dev+ino já contado)
  allocatedBytes: number | null;     // null quando API do volume não informar
  isHardLinkDuplicate: boolean;
  mtimeMs: number;
  reason: string;                    // justificativa legível do porquê é candidato
  recoveryMode: DeepCleanRecoveryMode;
}

export interface DeepCleanScanSession {
  sessionId: string;
  status: 'running' | 'completed' | 'partial' | 'cancelled' | 'failed';
  startedAt: number;
  finishedAt: number | null;
  currentCategory: DeepCleanCategoryId | null;
  scannedFiles: number;
  matchedCandidates: number;
  inaccessibleCount: number;
  reparseSkippedCount: number;
  hardLinkDedupedCount: number;
  totalLogicalBytes: number;
  totalEstimatedReclaimableBytes: number;
  warnings: string[];
  categories: DeepCleanCategorySummary[];
}
```

### Contratos IPC propostos (fechados + Zod)

- **Etapa 2 (somente leitura)**:
  - `deep-clean:catalog` → retorna regras versionadas e compatibilidade.
  - `deep-clean:scan-start` (`{ ruleIds?: string[], mode: 'quick' | 'deep' | 'custom' }`) → inicia sessão assíncrona e retorna `{ sessionId }`.
  - `deep-clean:scan-cancel` (`{ sessionId }`) → aciona `AbortController`.
  - `deep-clean:scan-status` (`{ sessionId }`) → retorna `DeepCleanScanSession`.
  - `deep-clean:scan-page` (`{ sessionId, category?, ruleId?, search?, offset, limit }`) → paginação de `DeepCleanCandidate[]` sem sobrecarregar IPC/DOM.
  - `deep-clean:export-preview` (`{ sessionId, redactUserPaths: true }`) → exportação JSON/Markdown sanitizada.
  - Evento `deep-clean:scan-progress` → streaming throttled (máx. 4 eventos/segundo).
- **Etapa 3 (execução e quarentena)**:
  - `deep-clean:plan-create` (`{ sessionId, candidateIds[] }`) → gera `planId` imutável.
  - `deep-clean:plan-execute` (`{ planId, useQuarantine: boolean, confirmedIrreversible?: boolean, confirmed: true }`).
  - `deep-clean:plan-stop-after-current` (`{ planId }`).
  - `deep-clean:quarantine-list`, `deep-clean:quarantine-restore`, `deep-clean:quarantine-purge`.

---

## 3. Recorte da Etapa 2 — Catálogo Inicial e Escopo de Varredura em Leitura

Na **Etapa 2**, nenhuma exclusão nova será executada — o foco é o motor de varredura real em leitura, integrado à área **Limpeza**, com o catálogo inicial validado:

| ID da Regra | Categoria | Raiz autorizada | Padrões / Exclusões | Idade mín. | Privilégio | Risco | Recuperação |
|---|---|---|---|---|---|---|---|
| `core.temp.user` | `windows-temp` | `%TEMP%` | `**` (exclui subpastas do próprio CoreShift) | 0h (aviso <24h) | Usuário | **Seguro** | Irreversível (temporário) |
| `core.temp.windows` | `windows-temp` | `%SystemRoot%\Temp` | `**` | 24h | Admin | **Seguro** | Irreversível (temporário) |
| `core.diag.wer-user` | `windows-diagnostics` | `%LOCALAPPDATA%\Microsoft\Windows\WER\ReportArchive` | `**` | 0h | Usuário | **Seguro** | Irreversível (relatório arquivado) |
| `core.diag.wer-system` | `windows-diagnostics` | `%ProgramData%\Microsoft\Windows\WER\ReportArchive` | `**` | 0h | Admin | **Seguro** | Irreversível (relatório arquivado) |
| `core.diag.crash-dumps` | `windows-diagnostics` | `%LOCALAPPDATA%\CrashDumps` | `*.dmp` | 24h | Usuário | **Moderado** | Quarentena suportada |
| `core.cache.thumbnails` | `windows-caches` | `%LOCALAPPDATA%\Microsoft\Windows\Explorer` | `thumbcache_*.db` | 0h | Usuário | **Seguro** | Cache regenerado pelo Windows |
| `core.cache.icon-cache` | `windows-caches` | `%LOCALAPPDATA%\Microsoft\Windows\Explorer` | `iconcache_*.db` | 0h | Usuário | **Seguro** | Cache regenerado pelo Windows |
| `core.temp.inet-cache` | `windows-caches` | `%LOCALAPPDATA%\Microsoft\Windows\INetCache\IE` | `**` | 24h | Usuário | **Seguro** | Cache regenerado |

---

## 4. Fluxos de Interface (Área **Limpeza**)

A área **Limpeza** preservará a identidade visual atual do CoreShift (`card`, tokens `--accent`, `--warn`, `--danger`, `--ok`, `cs-focus-ring`), evoluindo em abas limpas:
1. **Etapa 2**: adiciona a prévia navegável por categoria e por arquivo (tabela/lista paginada com busca, filtro por risco, coluna de regra/motivo/tamanho lógico vs. estimativa recuperável, selo de status *Completa / Parcial / Cancelada*, botão **Cancelar varredura** e **Exportar prévia sanitizada**). Todos os candidatos abrem desmarcados por padrão.
2. **Etapa 3**: adiciona fluxo **Revisar plano imutável → Escolher Quarentena ou Exclusão Permanente (confirmação separada) → Execução com Parar após item atual → Aba Quarentena / Restauração**.
3. **Etapa 5**: unifica os 4 modos no topo da área **Limpeza**: **Limpeza rápida**, **Limpeza profunda**, **Personalizada** e **Análise de armazenamento** (duplicados por tamanho + pré-hash + hash completo, arquivos grandes, pastas vazias, distribuição por extensão/volume).

---

## 5. Modelo de Ameaças e Controles de Segurança

| Ameaça | Mitigação obrigatória |
|---|---|
| **Path traversal / injeção via IPC** | Renderer envia somente `sessionId`, `planId` e `candidateId` (UUIDs). O processo principal nunca aceita caminhos crus do renderer. |
| **TOCTOU (substituição de arquivo/pasta por symlink entre prévia e execução)** | Plano imutável grava `(dev, ino, size, mtimeMs)` por arquivo. Antes de cada operação na Etapa 3, revalida toda a cadeia de diretórios da raiz até o alvo com `lstat` (rejeitando qualquer symlink/junção/reparse point) e confere `dev + ino` antes de mover/excluir. |
| **Exclusão de diretórios críticos do Windows ou dados pessoais** | Denylist rígida no código (`System32`, `SysWOW64`, `WinSxS`, `DriverStore`, `Windows\Installer`, `Users\<outro>`, `Documents`, `Desktop`, `Pictures`, `Saved Games`, `.ssh`, credenciais/perfis de navegador), avaliada independentemente das regras. |
| **Contagem falsa de espaço (hard links / arquivos esparsos)** | Deduplicação por `(dev, ino)` na varredura: apenas a primeira referência contribui para `estimatedReclaimableBytes`, evitando prometer espaço que não será liberado enquanto existir outro link. |
| **Regra externa maliciosa (Winapp2 na Etapa 4.5)** | Parser declarativo em subconjunto fechado (somente `DetectFile`, `FileKey` com `RECURSE`/`REMOVESELF` e `ExcludeKey`); bloqueio total de `RegKey`, scripts, variáveis desconhecidas e qualquer expansão fora das `allowedRoots`. |
| **Exposição de dados sensíveis em logs/exportações** | Exportação sanitizada substitui `%USERPROFILE%`, nome do usuário e nome da máquina antes de salvar o relatório. |

---

## 6. Recuperação e Quarentena (Etapa 3)

- **Diretório de quarentena**: `%LOCALAPPDATA%\CoreShift\quarantine\<planId>\`, com metadados em SQLite v9 (`deep_clean_runs`, `deep_clean_quarantine_items`) registrando caminho original, hash SHA-256, tamanho e data de expiração (padrão: 14 dias).
- **Cálculo transparente**: a UI exibirá sempre o **espaço ocupado pela quarentena** separado do espaço efetivamente liberado no disco (um arquivo movido para quarentena no mesmo volume só libera espaço real ao ser expurgado).
- **Restauração segura**: ao restaurar por operação ou item, verifica se o caminho original já existe; **nunca sobrescreve** silenciosamente (oferece restaurar com sufixo ou cancelar).
- **Ações irreversíveis**: categorias de exclusão direta (ex.: `Windows.old`, DISM `StartComponentCleanup`, purga de quarentena) exigem confirmação separada com explicação explícita da perda de rollback.

---

## 7. Métricas e Critérios de Aceite por Etapa

| Etapa | Escopo resumido | Métricas a registrar | Critérios objetivos de aceite |
|---|---|---|---|
| **Etapa 2 (✅ Concluída)** | Motor de varredura real em leitura + catálogo inicial + prévia paginada/exportável | Tempo de varredura, arquivos analisados, inacessíveis, reparse points e hard links deduplicados | Implementado em `src/core/deep-clean/` + `DeepCleanPreviewTab.tsx` + `tests/deep-clean-scanner.test.ts` (6 testes: arquivos reais sem alteração, regras sobrepostas, cancelamento, caminho longo >260 chars, reparse points, hard links, acesso negado e exportação sanitizada; **157 testes em 31 suítes**, `typecheck` e `build` verdes). |
| **Etapa 3 (✅ Concluída)** | Plano imutável + revalidação anti-TOCTOU + execução controlada + quarentena/restauração + SQLite v9 | Espaço liberado vs. quarentena, ignorados (`skipped-changed`/`skipped-reparse`/`skipped-in-use`), falhas | Implementado em `plan-executor.ts`, `quarantine-manager.ts`, `database.ts` (v9) e `DeepCleanPreviewTab.tsx`, com 5 testes em `tests/deep-clean-execution.test.ts` (**162 testes em 32 suítes**, `typecheck` e `build` verdes). |
| **Etapa 4 (✅ Concluída — 4.1–4.5)** | Catálogos por rodadas (4.1 Windows ✅, 4.2 Navegadores ✅, 4.3 GPU/Jogos ✅, 4.4 Apps/Dev ✅, 4.5 Winapp2 opcional ✅) | Cobertura de regras e tempo por categoria | 62 regras nativas verificadas (`catalog.ts` v1.4.0) + diagnóstico de inicialização órfã + parser estrito opcional Winapp2 (`winapp2-parser.ts`); **174 testes em 37 suítes**, `typecheck` e `build` verdes. |
| **Etapa 5 (✅ Concluída)** | Análise de armazenamento (duplicados, grandes, pastas vazias, distribuição) + 4 modos de UI | Tempo de varredura/hash, arquivos analisados, duplicados e hard links ignorados | Implementado em `storage-analyzer.ts`, `StorageAnalyzerTab.tsx`, `DeepCleanPreviewTab.tsx` (modo Personalizada + Winapp2 externo) e `tests/storage-analyzer.test.ts` (3 testes; **177 testes em 38 suítes**, `typecheck` e `build` verdes). |
| **Etapa 6 (✅ Concluída)** | Validação final multi-OS + fronteira independente com **Drivers** | Fixture 300 arquivos + 40 duplicados (varredura + quarentena + restauração + hash em ~853ms) | Auditoria das 5 referências de drivers documentada em `docs/DEEP-CLEAN-DRIVERS-BOUNDARY.md`; `DriverStore` preservado bloqueado; **179 testes em 39 suítes**, `typecheck`, `build` e `verify:release` verdes. |
