# Procedimentos de Recuperação — CoreShift

## 1. Escopo na versão 0.1.0

Na versão **0.1.0**, o CoreShift **não realiza alterações** no Registro, serviços, tarefas agendadas, arquivos do sistema ou planos de energia do Windows. Portanto, não há modificações de sistema a reverter nesta versão.

## 2. Redefinir configurações do próprio CoreShift

Caso deseje redefinir todas as preferências e logs locais do aplicativo:

1. Feche o CoreShift completamente pelo ícone da bandeja (*Sair do CoreShift*).
2. Abra a pasta `%APPDATA%\CoreShift`.
3. Remova ou renomeie `settings.json` (preferências) e/ou `coreshift.sqlite` (logs e histórico).
4. Ao abrir o CoreShift novamente, os arquivos serão recriados com os valores padrão.

## 3. Arquitetura de recuperação prevista para a v0.2.0

A partir da v0.2.0, antes de qualquer operação de escrita no sistema:
- O estado exato de cada entrada (existência prévia, tipo e valor) será salvo em um **snapshot imutável** no SQLite (`snapshots`) com integridade verificada por SHA-256.
- O usuário poderá reverter alterações individualmente ou restaurar o snapshot inteiro.
- A criação de Ponto de Restauração do Windows será oferecida como camada complementar, nunca como único mecanismo de recuperação.
