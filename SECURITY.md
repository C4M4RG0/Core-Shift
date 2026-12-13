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

## 4. Assinatura digital dos instaladores e política de releases

- Os instaladores NSIS atuais ainda não possuem assinatura digital Authenticode com certificado público; a verificação de integridade é fornecida por `SHA256SUMS.txt` em cada release.
- O workflow `.github/workflows/release.yml` publica releases em rascunho (`draft: true`) com o nome padronizado `CoreShift <tag>` para revisão manual antes da publicação.
- O roteiro completo para habilitar code signing no Windows (certificado OV/EV ou Azure Trusted Signing, configuração do `electron-builder` e secrets do GitHub Actions) está documentado em [docs/CODE-SIGNING-WINDOWS.md](docs/CODE-SIGNING-WINDOWS.md).
