# Fronteira Técnica — Deep Clean vs. Área Drivers

> **Etapa:** Etapa 6 — Validação final e fronteira com Drivers  
> **Data:** 2026-12-05  
> **Base:** CoreShift `v1.7.0+` (Deep Clean Etapas 1–6 + Área Drivers `v1.5.0`–`v1.5.4`)

---

## 1. Princípio Arquitetural de Fronteira

A área **Drivers** do CoreShift (`src/core/drivers-center/`, `src/core/gpu-drivers/`, `DriversPage.tsx`) permanece **estritamente independente** do módulo **Deep Clean** (`src/core/deep-clean/`):

1. **O Deep Clean nunca modifica o `DriverStore`**: `C:\Windows\System32\DriverStore` está bloqueado de forma permanente em `FORBIDDEN_ROOT_PATTERNS` (`src/core/deep-clean/path-expander.ts`).
2. **O que o Deep Clean cobre**: apenas resíduos de instaladores já baixados fora do DriverStore (ex.: `%ProgramData%\NVIDIA Corporation\Downloader` >72h) e caches de shaders de GPU (`D3DSCache`, `DXCache`, `GLCache`, `VkCache`, `ShaderCache`).
3. **Qualquer limpeza de pacotes antigos no DriverStore** exige uma **entrega separada na área Drivers**, utilizando exclusivamente `pnputil.exe` documentado (`/enum-drivers`, `/export-driver`, `/delete-driver` sem `/force` em drivers ativos), com proteção obrigatória de drivers em uso, drivers de boot/armazenamento (`Somente inventário`), verificação de compatibilidade e backup exportável prévio.

---

## 2. Cobertura Atual da Área Drivers do CoreShift

| Capacidade | Estado no CoreShift (`v1.5.4` / `v1.7.0`) | Evidência no código |
|---|---|---|
| Matching por Hardware IDs (`SUBSYS&REV` → `SUBSYS` → `VEN&DEV`) | **Implementado** | `src/core/drivers-center/compatibility-evaluator.ts`, `tests/drivers-compatibility.test.ts` |
| Detecção de drivers nativos do Windows e dispositivos sem atualização | **Implementado** (6 estados explicáveis + `awaiting-query`) | `compatibility-evaluator.ts`, `tests/drivers-b550m-log.test.ts` |
| Fontes oficiais (WUA COM, Microsoft Update Catalog, OEMs AMD/Intel/Gigabyte/ASUS/MSI/ASRock/Dell/Logitech/AULA) | **Implementado** (allowlist fechada de hosts HTTPS) | `source-discovery.ts`, `board-profiles.ts`, `docs/DRIVERS-COVERAGE-MATRIX.md` |
| Verificação de assinatura Authenticode antes de instalar | **Implementado** | `scripts/powershell/verify-signature.ps1`, `drivers-center-service.ts` |
| Instalação via `pnputil.exe` sem shell + backup prévio + reinicialização pendente | **Implementado** (SQLite `driver_ignored_versions` e `driver_pending_reboot`) | `drivers-center-service.ts`, `database.ts` (schema v8) |
| Log diagnóstico exportável sanitizado (JSON Lines `.log`) | **Implementado** | `src/core/drivers-center/scan-log.ts` |
| Remoção de pacotes antigos (`oem*.inf` inativos) do DriverStore | **Não habilitado** (reservado para entrega dedicada futura na área Drivers) | `FORBIDDEN_ROOT_PATTERNS` bloqueia `DriverStore` no Deep Clean |

---

## 3. Auditoria das 5 Referências de Drivers

| Projeto | Função comprovada | Licença | Comparação com o CoreShift | Decisão de fronteira |
|---|---|---|---|---|
| **Driver Store Explorer (RAPR)** (`lostindark/DriverStoreExplorer`) | Lista, exporta e remove pacotes antigos de terceiros do `DriverStore` (*Smart Cleanup*) usando `pnputil.exe`, DISM e APIs nativas do Windows. | **GPLv2+** (copyleft — proibido copiar código) | O CoreShift já possui `pnputil.exe` na allowlist e backup de driver, mas não faz purga de pacotes antigos do DriverStore. | **Referência conceitual apenas para entrega futura separada na área Drivers** (nunca no Deep Clean; nunca usar `/force` em drivers ativos). |
| **Snappy Driver Installer Origin (SDIO)** (`sourceforge.net/projects/snappy-driver-installer-origin/`) | Matching de HWIDs via `SetupDiGetDeviceRegistryProperty` contra DriverPacks offline baixados via torrent/mirrors. | **GPLv3** (copyleft — proibido copiar código) | O CoreShift prioriza fontes oficiais (WUA, MS Update Catalog, OEMs) com verificação Authenticode e **não** adota DriverPacks de terceiros/P2P. | **Rejeitar DriverPacks/P2P**; manter fontes oficiais verificadas na área Drivers. |
| **OpenDriverUpdater** (`OpenDriverUpdater/OpenDriverUpdater`) | Detecção WMI/PnP, busca no Microsoft Update Catalog + Intel/AMD/NVIDIA, validação Authenticode + SHA-256 e instalação via `pnputil`. | **MIT** | Arquitetura muito semelhante à já construída na área **Drivers** do CoreShift (`v1.5.0`–`v1.5.4`). | **Manter núcleo próprio da área Drivers** (já cobre os mesmos princípios de segurança e transparência). |
| **VOF-Drivers** (`v4gn32/vof-drivers`) | **Indisponível / não indexado** nas buscas públicas consultadas em 2026-12-05. | Não verificada | Sem evidência auditável disponível neste ambiente. | **Não integrar** (registrado como fonte indisponível). |
| **MichDrivers** (`Michaelunkai/michdrivers`) | **Indisponível / não indexado** nas buscas públicas consultadas em 2026-12-05. | Não verificada | Sem evidência auditável disponível neste ambiente. | **Não integrar** (registrado como fonte indisponível). |
