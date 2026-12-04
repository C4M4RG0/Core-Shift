# Procedimentos de Recuperação — CoreShift

## 1. Snapshots automáticos e restauração (v0.2.0+)

Antes de aplicar qualquer otimização no Windows, o CoreShift grava automaticamente um **snapshot imutável** em `%APPDATA%\CoreShift\coreshift.sqlite` (tabela `snapshots`) com:
- Existência prévia, tipo (`REG_DWORD`/`REG_SZ`) e valor original de cada entrada do Registro;
- Estratégia exata de reversão (`restore-value` para restaurar o valor anterior ou `delete-value` para remover valores criados);
- Hash de integridade **SHA-256** verificado antes de qualquer restauração ou exportação.

### Como reverter alterações
1. Abra **Histórico e restauração** no menu lateral do CoreShift.
2. Localize o snapshot desejado e clique em:
   - **Comparar atual**: verifica se alguma chave foi alterada externamente após a aplicação.
   - **Itens > Reverter item**: desfaz uma única otimização específica.
   - **Restaurar lote**: restaura todas as otimizações do snapshot em ordem reversa com verificação pós-reversão.
3. Você também pode **Exportar** snapshots para `.json` e **Importar** backups validados (a importação valida o SHA-256 e nunca aplica alterações automaticamente).

## 2. Redefinir configurações do próprio CoreShift

Caso deseje redefinir todas as preferências e logs locais do aplicativo (mantenha backup dos snapshots antes de remover o `.sqlite`!):

1. Feche o CoreShift completamente pelo ícone da bandeja (*Sair do CoreShift*).
2. Abra a pasta `%APPDATA%\CoreShift`.
3. Remova ou renomeie `settings.json` (preferências). Para limpar logs preservando snapshots, utilize a própria interface ou exporte seus snapshots antes de mover `coreshift.sqlite`.
4. Ao abrir o CoreShift novamente, os arquivos serão recriados com os valores padrão.
