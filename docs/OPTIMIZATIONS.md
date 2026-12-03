# Catálogo de Otimizações — CoreShift

Este documento cataloga todas as otimizações registradas em `src/optimizations/catalog.ts`, sua classificação de risco, compatibilidade e evidências técnicas.

> **Estado na v0.1.0**: Todas as entradas abaixo são executadas exclusivamente em modo de **detecção e simulação**. Nenhuma chave do Registro é modificada nesta versão.

| ID | Nome | Categoria | Risco | Admin | Reinício | Reversível |
|---|---|---|---|---|---|---|
| `windows.visual.transparency` | Desativar efeitos de transparência | Visual | Segura | Não | Nenhum | Sim |
| `windows.visual.window-animations` | Desativar animações ao minimizar/maximizar | Visual | Segura | Não | Logoff | Sim |
| `windows.suggestions.start-menu` | Desativar sugestões no Menu Iniciar | Sugestões | Segura | Não | Nenhum | Sim |
| `windows.suggestions.tips` | Desativar dicas e notificações promocionais | Sugestões | Segura | Não | Nenhum | Sim |
| `windows.suggestions.settings-app` | Desativar conteúdo sugerido nas Configurações | Sugestões | Segura | Não | Nenhum | Sim |
| `windows.privacy.advertising-id` | Desativar ID de publicidade do Windows | Privacidade | Segura | Não | Nenhum | Sim |
| `windows.privacy.tailored-experiences` | Desativar experiências personalizadas | Privacidade | Segura | Não | Nenhum | Sim |
| `windows.privacy.activity-history` | Desativar publicação do Histórico de Atividades | Privacidade | Moderada | Sim | Nenhum | Sim |
| `windows.search.disable-web-suggestions` | Desativar resultados da Web (Bing) na busca | Pesquisa | Moderada | Não | Explorer | Sim |
| `windows.gaming.game-mode` | Ativar Modo de Jogo do Windows | Gaming | Segura | Não | Nenhum | Sim |
| `windows.gaming.disable-game-dvr` | Desativar gravação em segundo plano (Game DVR) | Gaming | Segura | Não | Nenhum | Sim |
| `windows.gaming.hags-check` | Diagnóstico de HAGS (`HwSchMode`) | Gaming | Segura (Somente diagnóstico) | Não | Reboot | Sim |

## Critérios de classificação

- **Segura**: corresponde a uma configuração oficial de usuário (`HKCU`) exposta pela própria interface do Windows, sem impacto em segurança, estabilidade ou serviços críticos.
- **Moderada**: envolve política (`Policies`) ou exige privilégio administrativo (`HKLM`) ou reinicialização do Explorer.
- **Avançada / Experimental**: reservadas para versões futuras após evidência técnica rigorosa e mecanismo completo de backup/reversão.
