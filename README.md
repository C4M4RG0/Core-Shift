# CoreShift

Central desktop para monitoramento de hardware, diagnóstico e otimização segura de computadores Windows.

## Visão geral

O **CoreShift** é um aplicativo desktop independente para Windows 10/11 (x64) construído com Electron, React, TypeScript, Vite, Tailwind CSS e SQLite nativo (`node:sqlite`).

Princípios fundamentais do projeto:

- **Transparência técnica**: dados inacessíveis são exibidos como *“Não disponível”*, nunca inventados.
- **Segurança por arquitetura**: `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`, protocolo customizado `app://coreshift`, CSP estrita, lista fechada de canais IPC com validação Zod e registro fechado de scripts PowerShell embutidos.
- **Nenhuma alteração silenciosa**: toda otimização passa por detecção real, simulação prévia, snapshot automático com integridade `SHA-256` em SQLite, confirmação explícita, verificação pós-escrita e rollback automático em falha parcial.
- **21 módulos completos**: Visão geral, Otimizações, Gaming (7 plataformas + preferência oficial de GPU + planos de energia), Hardware (CPU, GPU, RAM, Armazenamento), Rede e internet, Gerenciamento do Windows (Processos, Serviços, Inicialização, Aplicativos, Debloat, Limpeza), Privacidade, Energia, Ferramentas, Diagnóstico (Confiabilidade, Inventário, Atualizações/Drivers, Alertas, Proteções, Pacote de suporte), Benchmarks, Histórico/Restauração e Configurações.
- **Operação local**: sem telemetria oculta e sem execução de scripts baixados da internet.

## Requisitos de desenvolvimento

- Windows 10/11 x64
- Node.js >= 22.12 (desenvolvido com Node.js 26 / Electron 45)
- npm

## Instalação e execução

```powershell
# Instalar dependências
npm install

# Executar em modo de desenvolvimento
npm run dev

# Verificar tipos TypeScript
npm run typecheck

# Executar testes automatizados
npm test

# Compilar produção (main, preload e renderer)
npm run build

# Gerar instalador NSIS (.exe)
npm run dist

# Gerar hashes SHA-256 e verificar integridade dos artefatos de release
npm run checksums
npm run verify:release
```

## Estrutura do projeto

Consulte [ARCHITECTURE.md](./ARCHITECTURE.md) para detalhes da arquitetura e decisões técnicas, [ROADMAP.md](./ROADMAP.md) para o planejamento das próximas versões e [docs/PROJECT-STATUS.md](./docs/PROJECT-STATUS.md) para o estado atual do desenvolvimento.
