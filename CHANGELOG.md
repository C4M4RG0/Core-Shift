# Changelog — CoreShift

Todas as alterações notáveis deste projeto serão documentadas neste arquivo.
O formato segue [Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/) e [Versionamento Semântico](https://semver.org/lang/pt-BR/).

## [0.1.0] - 2026-12-03

### Adicionado
- Fundação do aplicativo desktop **CoreShift** (Electron 45, React 19, TypeScript, Vite 8, Tailwind CSS 4, Zustand, Recharts, Zod).
- Arquitetura de segurança: `contextIsolation`, `sandbox`, `nodeIntegration: false`, protocolo customizado `app://coreshift`, CSP estrita, validação de origem e parâmetros IPC, Electron Fuses (`runAsNode: false`, integridade ASAR) e registro fechado de scripts PowerShell somente leitura.
- Coleta real de inventário de hardware e sistema (Windows, edição/build, LTSC, CPU, GPU com leitura de VRAM > 4 GB, placa-mãe, BIOS/UEFI, módulos de RAM, discos físicos SSD/HDD/NVMe, volumes e monitores).
- Monitoramento em tempo real de CPU (total e por núcleo), frequência, RAM, GPU (WDDM), disco, rede, processos/threads, zona térmica ACPI (quando disponível) e tempo de atividade.
- Interface desktop com tema escuro padrão, tema claro opcional, cor de destaque configurável e barra lateral recolhível com os 21 módulos planejados.
- Motor declarativo de otimização com 12 itens documentados, detecção real de estado via `reg.exe query` e simulação completa antes/depois (aplicação real bloqueada até v0.2.0).
- Persistência local em SQLite (`node:sqlite`) para logs e histórico de operações, e `settings.json` com gravação atômica.
- Ícone na bandeja do sistema, inicialização opcional com o Windows e instalador NSIS (`.exe`) para Windows x64 com hash SHA-256.
- Suíte inicial de testes automatizados (Vitest) e documentação técnica completa.
