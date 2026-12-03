# Instruções Permanentes para Agentes de Desenvolvimento (AGENTS.md)

Este arquivo define regras permanentes que qualquer agente de IA ou engenheiro deve seguir ao trabalhar no repositório **CoreShift**.

## 1. Regras inegociáveis

1. **Nunca alterar o sistema de desenvolvimento**: não aplique otimizações reais no computador de desenvolvimento. Use mocks, testes unitários ou VMs isoladas.
2. **Nunca inventar métricas**: se um sensor ou informação do sistema não estiver acessível, retorne `null` no backend e exiba `"Não disponível"` na interface.
3. **Módulos não implementados**: nunca simule dados ou finja que um módulo funciona. Marque claramente como indisponível e informe a versão prevista.
4. **Segurança em primeiro lugar**:
   - Nunca reabilite `nodeIntegration`, desative `contextIsolation` ou `sandbox`.
   - Nunca aceite comandos PowerShell/CMD/Registro arbitrários vindos do renderer.
   - Todo novo canal IPC deve ser adicionado em `src/shared/constants/ipc-channels.ts`, validado com Zod em `src/shared/schemas/ipc.ts` e protegido por `validateIpcSender`.
5. **Backup antes de aplicação**: a aplicação real de otimizações (`allowApply: true`) só pode ser habilitada quando o módulo completo de Backup, Snapshots e Restauração estiver implementado e testado (v0.2.0).
6. **Não publicar remotamente sem autorização explícita do usuário**.

## 2. Fluxo de trabalho obrigatório

Antes de concluir qualquer alteração:
1. Leia `docs/PROJECT-STATUS.md` para entender o estado atual.
2. Execute `npm run typecheck`.
3. Execute `npm test`.
4. Execute `npm run build`.
5. Atualize `CHANGELOG.md` e `docs/PROJECT-STATUS.md`.

## 3. Convenções técnicas

- Idioma da interface e documentação: **Português do Brasil (pt-BR)**, mantendo strings organizadas para futura internacionalização.
- Aliases configurados: `@main`, `@shared`, `@core`, `@optimizations`, `@scripts`, `@renderer`.
- SQLite usa `node:sqlite` nativo (não adicionar `better-sqlite3` sem ADR justificando).
- No ambiente Windows deste workspace, caso `npm.ps1` esteja bloqueado pela ExecutionPolicy do PowerShell, use `npm.cmd`.
