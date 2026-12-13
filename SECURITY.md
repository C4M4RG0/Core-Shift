# Política e Arquitetura de Segurança — CoreShift

## 1. Requisitos obrigatórios de arquitetura

- **Isolamento do Renderer**: `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`, `webSecurity: true`, `webviewTag: false`, `allowRunningInsecureContent: false`.
- **Origem confiável**: em produção, o renderer é servido exclusivamente via protocolo customizado `app://coreshift` com validação contra path traversal.
- **Content Security Policy (CSP)**: em produção, `default-src 'self'; script-src 'self'; connect-src 'none'; object-src 'none'; frame-ancestors 'none'`.
- **IPC restrito**:
  - Lista fechada de canais em `src/shared/constants/ipc-channels.ts`.
  - Validação de `event.sender` e origem do frame em todos os handlers.
  - Validação estrita de parâmetros com Zod (`.strict()`).
- **Execução de processos do sistema**:
  - Somente binários permitidos (`powershell.exe`, `reg.exe`, `powercfg.exe`) resolvidos por caminho absoluto em `%SystemRoot%\System32`.
  - `shell: false`, argumentos validados e timeout obrigatório.
  - Scripts PowerShell são embutidos no bundle (`app.asar`) e protegidos por `enableEmbeddedAsarIntegrityValidation: true` e `onlyLoadAppFromAsar: true`.
  - O frontend **nunca** envia comandos PowerShell/CMD arbitrários ao backend.
- **Electron Fuses**: `runAsNode: false`, `enableNodeOptionsEnvironmentVariable: false`, `enableNodeCliInspectArguments: false`, `grantFileProtocolExtraPrivileges: false`, `enableCookieEncryption: true`.
- **Links externos**: `shell.openExternal` aceita apenas HTTPS em domínios da allowlist (`EXTERNAL_URL_ALLOWLIST`).

## 2. Operações explicitamente proibidas no CoreShift

O CoreShift **nunca** implementará:
- Desativação de antivírus (Microsoft Defender ou terceiros);
- Desativação de firewall do Windows;
- Contorno do UAC;
- Desativação forçada do Windows Update;
- Desativação de Secure Boot ou recursos de segurança do núcleo;
- Modificação de sistemas anticheat ou arquivos protegidos de jogos;
- Download e execução de scripts remotos não verificados;
- Telemetria oculta ou coleta de dados pessoais;
- Alterações silenciosas durante instalação, abertura ou desinstalação.

## 3. Princípio do menor privilégio

O instalador e o executável operam como `asInvoker`. Elevação administrativa só será solicitada de forma explícita e pontual em versões futuras quando o usuário confirmar uma operação que exija privilégios elevados.

## 4. Assinatura digital dos instaladores, proveniência (SLSA) e política de releases

- Os instaladores NSIS atuais ainda não possuem assinatura digital Authenticode com certificado público; a verificação de integridade é fornecida por `SHA256SUMS.txt` em cada release.
- O workflow `.github/workflows/release.yml` gera **atestação de proveniência de build (SLSA)** via `actions/attest-build-provenance` (com `id-token: write` e `attestations: write` restritos ao job de release) para o instalador `.exe` e para o arquivo `SHA256SUMS.txt`.
- Usuários podem verificar criptograficamente que o instalador foi construído pelo repositório oficial do CoreShift no GitHub Actions utilizando o [GitHub CLI (`gh`)](https://cli.github.com/):

```powershell
gh attestation verify CoreShift-Setup-<versão>-x64.exe --repo C4M4RG0/Core-Shift
gh attestation verify SHA256SUMS.txt --repo C4M4RG0/Core-Shift
```

- O workflow `.github/workflows/release.yml` publica releases em rascunho (`draft: true`) com o nome padronizado `CoreShift <tag>` para revisão manual antes da publicação.
- O roteiro completo para habilitar code signing no Windows (certificado OV/EV ou Azure Trusted Signing, configuração do `electron-builder` e secrets do GitHub Actions) está documentado em [docs/CODE-SIGNING-WINDOWS.md](docs/CODE-SIGNING-WINDOWS.md).

## 5. Segurança da cadeia de suprimentos e auditoria de dependências (`npm audit`)

- **GitHub Actions fixadas por commit SHA**: todas as actions em `.github/workflows/ci.yml`, `.github/workflows/release.yml` e `.github/workflows/codeql.yml` são referenciadas pelo hash SHA completo de 40 caracteres (com comentário da versão) e seguem permissões mínimas (`permissions`).
- **Atualizações e análise estática automatizadas**: `.github/dependabot.yml` monitora semanalmente os ecossistemas `npm` e `github-actions` com agrupamento de atualizações minor/patch; `.github/workflows/codeql.yml` executa análise estática CodeQL para JavaScript/TypeScript em `push`, `pull_request` e agendamento semanal.
- **Estado atual do `npm audit`**:
  - **0 vulnerabilidades críticas e 0 vulnerabilidades altas**: o alerta de severidade alta na dependência transitiva `tar` (`<=8.0.1`) foi eliminado via `overrides.tar: "^8.1.8"` em `package.json`, preservando `electron-builder@^26.18.0`.
  - **11 alertas moderados remanescentes (exclusivos de build / `devDependencies`)**: referem-se a `glob <=14.0.5` e `minimatch 7.0.0–11.0.7` na árvore transitiva de empacotamento do `electron-builder@26.18.1` (`@electron/asar`, `@electron/universal`, `app-builder-lib`, `dmg-builder`, `electron-builder-squirrel-windows`, `electron-winstaller`, `rimraf`, `temp`). Nenhuma dessas dependências é empacotada no aplicativo Electron instalado no computador do usuário.
  - **Por que `npm audit fix --force` não é utilizado**: a correção forçada rebaixaria `electron-builder` para `25.1.0`, introduzindo regressões no empacotamento e nos Electron Fuses.
  - **Plano de acompanhamento**: os PRs semanais do Dependabot acompanham as novas versões de `electron-builder` (26.x/27.x) e suas dependências transitivas; assim que o upstream atualizar `glob`/`minimatch`, os alertas remanescentes serão resolvidos sem regressão.
