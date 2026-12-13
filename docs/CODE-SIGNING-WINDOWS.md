# Roteiro de Assinatura Digital (Code Signing) no Windows — CoreShift

> **Estado atual**: os instaladores NSIS do CoreShift (`CoreShift-Setup-<versão>-x64.exe`) ainda **não** são assinados digitalmente com certificado público de code signing. A integridade dos binários distribuídos é verificada atualmente via `SHA256SUMS.txt`. Este documento registra o caminho completo para habilitar a assinatura digital no Windows sem alterar o comportamento atual nesta etapa.

Referência oficial: [Code Signing no Windows com electron-builder](https://www.electron.build/code-signing-win)

---

## 1. Escolha do certificado de Code Signing

Desde junho de 2023, as regras do CA/Browser Forum exigem que chaves privadas de certificados públicos OV/EV fiquem armazenadas em hardware criptográfico compatível com FIPS 140-2 Nível 2 (token USB ou HSM em nuvem). Não é mais possível emitir arquivos `.pfx` soltos para novos certificados públicos.

As duas opções recomendadas para o CoreShift são:

### Opção A — Azure Trusted Signing (recomendada para CI/CD no GitHub Actions)
- Serviço gerenciado da Microsoft com chaves em HSM na nuvem, rotação automática e construção acelerada de reputação no Windows Defender SmartScreen.
- Integração nativa no `electron-builder` v26+ (`win.azureSignOptions`), sem necessidade de gerenciar token USB físico nem exportar `.pfx`.
- Requisitos: conta Azure elegível, validação de identidade (organização ou desenvolvedor individual elegível), criação de um recurso *Trusted Signing Account* e um *Certificate Profile* (`PublicTrust`).

### Opção B — Certificado OV ou EV em HSM na nuvem (DigiCert KeyLocker, Sectigo, SSL.com eSigner)
- Certificado emitido por Autoridade Certificadora pública (OV ou EV; EV reduz avisos iniciais do SmartScreen mais rapidamente).
- Para uso em GitHub Actions, exige HSM em nuvem com CLI de assinatura (`smctl` / `CodeSignTool`) ou integração via script customizado de `sign` no `electron-builder`.
- Certificados `.pfx` legados continuam tecnicamente suportados pelo `electron-builder` via `CSC_LINK` / `CSC_KEY_PASSWORD`, mas apenas para certificados emitidos antes das regras de HSM ou ambientes internos/privados.

---

## 2. Configuração necessária no `electron-builder.yml`

O arquivo [electron-builder.yml](../electron-builder.yml) já possui `win.signAndEditExecutable: true`. Ao ativar a assinatura, será necessário adicionar **uma** das configurações abaixo na seção `win:`:

### Com Azure Trusted Signing
```yaml
win:
  signAndEditExecutable: true
  azureSignOptions:
    publisherName: "CoreShift" # Deve corresponder exatamente ao Subject CN/O do perfil
    endpoint: "https://eus.codesigning.azure.net/"
    certificateProfileName: "<nome-do-perfil>"
    codeSigningAccountName: "<nome-da-conta-trusted-signing>"
```

### Com certificado OV/EV em HSM na nuvem ou `signtoolOptions`
```yaml
win:
  signAndEditExecutable: true
  signtoolOptions:
    publisherName:
      - "CoreShift"
    signingHashAlgorithms:
      - sha256
    rfc3161TimeStampServer: "http://timestamp.digicert.com"
    # Para HSM em nuvem, configurar `sign: "./scripts/sign-win.cjs"` invocando a CLI oficial do provedor sem shell
```

> **Importante:** o `electron-builder` assina `CoreShift.exe`, o desinstalador interno e o instalador final `CoreShift-Setup-<versão>-x64.exe`. O carimbo de tempo RFC 3161 (`rfc3161TimeStampServer`) é obrigatório para que a assinatura permaneça válida após a expiração do certificado.

---

## 3. Secrets e permissões no GitHub Actions (`.github/workflows/release.yml`)

### Para Azure Trusted Signing (preferível com OIDC sem segredo estático)
- Adicionar permissão `id-token: write` no job de release e autenticar com `azure/login@v2`, configurando nos *Repository/Environment Secrets*:
  - `AZURE_TENANT_ID`
  - `AZURE_SUBSCRIPTION_ID`
  - `AZURE_CLIENT_ID`
  - (Opcional, caso não use OIDC): `AZURE_CLIENT_SECRET`
- Variáveis de configuração (Secrets ou Variables):
  - `AZURE_SIGNING_ENDPOINT`
  - `AZURE_CODE_SIGNING_ACCOUNT`
  - `AZURE_CERT_PROFILE`

### Para certificado OV/EV em HSM na nuvem (ou PFX em ambiente privado)
- **HSM em nuvem**: credenciais de API/certificado do provedor (ex.: `SM_API_KEY`, `SM_HOST`, `SM_CLIENT_CERT_FILE_B64`, `SM_CLIENT_CERT_PASSWORD` para DigiCert KeyLocker, ou equivalentes do eSigner).
- **PFX legado/interno**:
  - `CSC_LINK` (conteúdo base64 do `.pfx` ou URL protegida)
  - `CSC_KEY_PASSWORD` (senha do `.pfx`)
- Recomenda-se proteger os secrets num **GitHub Environment** (ex.: `release-production`) com aprovação obrigatória do mantenedor antes da execução do job.

---

## 4. Ordem de verificação no pipeline de release

Quando a assinatura for habilitada, a ordem no `.github/workflows/release.yml` deve ser:
1. `npm run dist` — empacota e **assina** `CoreShift.exe`, o uninstaller e `CoreShift-Setup-<versão>-x64.exe`.
2. **Verificação da assinatura Authenticode** (ex.: `Get-AuthenticodeSignature` exigindo `Status == Valid` e `O=` igual ao publicador oficial).
3. `npm run checksums` e `npm run verify:release` — gera `SHA256SUMS.txt` **depois** da assinatura (pois assinar altera o hash SHA-256 do `.exe`).
4. Publicação da release em rascunho (`draft: true`) com título padronizado `CoreShift ${{ github.ref_name }}` para revisão manual antes da publicação pública.
