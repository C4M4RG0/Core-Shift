import { runScriptJson } from './powershell';

export type SignatureTrustMode = 'vendor' | 'whql' | 'vendor-or-whql';
export type AppliedSignatureTrust = 'vendor' | 'whql' | 'rejected';

export const WHQL_EXPECTED_CN = 'Microsoft Windows Hardware Compatibility Publisher';
export const WHQL_EXPECTED_O = 'Microsoft Corporation';

export interface RawAuthenticodePayload {
  status: string;
  signerSubject: string | null;
  thumbprint?: string | null;
  issuer?: string | null;
}

export interface AuthenticodeEvaluationResult {
  valid: boolean;
  status: string;
  signerSubject: string | null;
  commonName?: string | null;
  organization: string | null;
  thumbprint: string | null;
  issuer: string | null;
  appliedTrustType?: AppliedSignatureTrust;
  reason: string;
}

export interface PackageSignatureTrustOptions {
  /** Tipo de confiança aceito pela oferta (padrão estrito: 'vendor'). */
  trustMode?: SignatureTrustMode;
  /** True quando o pacote .zip foi validado contra um expectedSha256 fixado na oferta. */
  hasPinnedSha256Match?: boolean;
  /** Valor resolvido da diretiva Provider na seção [Version] do INF (com resolução de [Strings]). */
  infProvider?: string | null;
}

/**
 * Faz o parse de um Distinguished Name (X.500 / RFC 4514 / X509Certificate2.Subject)
 * respeitando valores entre aspas (ex.: O="Advanced Micro Devices, Inc.")
 * e caracteres escapados por barra invertida (ex.: O=Advanced Micro Devices\, Inc.).
 */
export function parseDistinguishedName(dn: string): Map<string, string[]> {
  const attrs = new Map<string, string[]>();
  const input = dn.trim();
  if (!input) return attrs;

  let i = 0;
  const len = input.length;

  while (i < len) {
    // Pula espaços e separadores extras
    while (i < len && (input[i] === ' ' || input[i] === '\t' || input[i] === ',' || input[i] === ';')) {
      i += 1;
    }
    if (i >= len) break;

    // Lê a chave do atributo até '='
    const keyStart = i;
    while (i < len && input[i] !== '=' && input[i] !== ',' && input[i] !== ';') {
      i += 1;
    }
    if (i >= len || input[i] !== '=') {
      // Segmento malformado sem '=' — avança até o próximo separador
      while (i < len && input[i] !== ',' && input[i] !== ';') i += 1;
      continue;
    }

    const key = input.slice(keyStart, i).trim().toUpperCase();
    i += 1; // consome '='

    // Pula espaços após '='
    while (i < len && (input[i] === ' ' || input[i] === '\t')) i += 1;

    let value = '';
    if (i < len && input[i] === '"') {
      // Valor entre aspas: vírgulas e pontos-e-vírgula internos fazem parte do valor
      i += 1; // consome '"' de abertura
      while (i < len) {
        const ch = input[i]!;
        if (ch === '\\' && i + 1 < len) {
          value += input[i + 1]!;
          i += 2;
          continue;
        }
        if (ch === '"') {
          if (i + 1 < len && input[i + 1] === '"') {
            // Aspas duplicadas escapadas ("")
            value += '"';
            i += 2;
            continue;
          }
          i += 1; // consome '"' de fechamento
          break;
        }
        value += ch;
        i += 1;
      }
      // Avança até o próximo separador de RDN
      while (i < len && input[i] !== ',' && input[i] !== ';') {
        i += 1;
      }
    } else {
      // Valor sem aspas: respeita escapes com barra invertida (\,)
      let raw = '';
      while (i < len) {
        const ch = input[i]!;
        if (ch === '\\' && i + 1 < len) {
          raw += input[i + 1]!;
          i += 2;
          continue;
        }
        if (ch === ',' || ch === ';') {
          break;
        }
        raw += ch;
        i += 1;
      }
      value = raw.trim();
    }

    if (key.length > 0) {
      const list = attrs.get(key) ?? [];
      list.push(value.trim());
      attrs.set(key, list);
    }

    // Consome separador de RDN se presente
    if (i < len && (input[i] === ',' || input[i] === ';')) {
      i += 1;
    }
  }

  return attrs;
}

/**
 * Extrai estritamente o atributo `O=` (Organization) do Distinguished Name.
 * Nunca utiliza `CN=` como substituto de `O=`.
 */
export function extractOrganizationFromDn(dn: string | null | undefined): string | null {
  if (!dn || typeof dn !== 'string' || dn.trim().length === 0) return null;
  const attrs = parseDistinguishedName(dn);
  const orgValues = attrs.get('O');
  if (!orgValues || orgValues.length === 0) return null;
  const firstNonEmpty = orgValues.find((v) => v.trim().length > 0);
  return firstNonEmpty ? firstNonEmpty.trim() : null;
}

/**
 * Extrai estritamente o atributo `CN=` (Common Name) do Distinguished Name.
 */
export function extractCommonNameFromDn(dn: string | null | undefined): string | null {
  if (!dn || typeof dn !== 'string' || dn.trim().length === 0) return null;
  const attrs = parseDistinguishedName(dn);
  const cnValues = attrs.get('CN');
  if (!cnValues || cnValues.length === 0) return null;
  const firstNonEmpty = cnValues.find((v) => v.trim().length > 0);
  return firstNonEmpty ? firstNonEmpty.trim() : null;
}

/**
 * Avalia assinatura Authenticode modelando explicitamente:
 * - `vendor`: status === 'Valid' e `O=` exato do fabricante (`CN=` nunca substitui `O=`);
 * - `whql`: status === 'Valid', `CN=Microsoft Windows Hardware Compatibility Publisher` e
 *   `O=Microsoft Corporation` exatos, exigindo ainda evidência ligada ao pacote
 *   (`hasPinnedSha256Match` ou `infProvider` igual ao fabricante esperado);
 * - `vendor-or-whql`: aceita `vendor` ou `whql` (sempre respeitando as exigências de cada modo).
 */
export function evaluatePackageSignatureTrust(
  payload: RawAuthenticodePayload,
  expectedPublisher: string,
  opts?: PackageSignatureTrustOptions
): AuthenticodeEvaluationResult {
  const trustMode: SignatureTrustMode = opts?.trustMode ?? 'vendor';
  const status = typeof payload.status === 'string' && payload.status.trim() ? payload.status.trim() : 'UnknownError';
  const signerSubject =
    typeof payload.signerSubject === 'string' && payload.signerSubject.trim().length > 0
      ? payload.signerSubject.trim()
      : null;
  const thumbprint =
    typeof payload.thumbprint === 'string' && payload.thumbprint.trim().length > 0
      ? payload.thumbprint.trim()
      : null;
  const issuer =
    typeof payload.issuer === 'string' && payload.issuer.trim().length > 0
      ? payload.issuer.trim()
      : null;
  const expected = expectedPublisher.trim();

  const organization = extractOrganizationFromDn(signerSubject);
  const commonName = extractCommonNameFromDn(signerSubject);

  const reject = (reason: string): AuthenticodeEvaluationResult => ({
    valid: false,
    status,
    signerSubject,
    commonName,
    organization,
    thumbprint,
    issuer,
    appliedTrustType: 'rejected',
    reason
  });

  if (status !== 'Valid') {
    return reject(`Assinatura Authenticode com status inválido (${status}).`);
  }
  if (!signerSubject) {
    return reject('Certificado do assinante sem campo Subject.');
  }
  if (!expected) {
    return reject('Publicador esperado não informado para validação.');
  }
  if (!organization) {
    return reject('Subject do certificado não contém atributo O= (Organization) válido.');
  }

  // 1. Verifica confiança direta do fabricante (O= exato)
  if (trustMode === 'vendor' || trustMode === 'vendor-or-whql') {
    if (organization.toLowerCase() === expected.toLowerCase()) {
      return {
        valid: true,
        status,
        signerSubject,
        commonName,
        organization,
        thumbprint,
        issuer,
        appliedTrustType: 'vendor',
        reason: `Assinatura Valid confirmada pelo fabricante O="${organization}".`
      };
    }
    if (trustMode === 'vendor') {
      return reject(`Publicador O="${organization}" diverge do esperado "${expected}".`);
    }
  }

  // 2. Verifica confiança WHQL (somente quando a oferta declara trustMode 'whql' ou 'vendor-or-whql')
  if (trustMode === 'whql' || trustMode === 'vendor-or-whql') {
    const isWhqlOrg = organization.toLowerCase() === WHQL_EXPECTED_O.toLowerCase();
    const isWhqlCn = Boolean(commonName && commonName.toLowerCase() === WHQL_EXPECTED_CN.toLowerCase());

    if (!isWhqlOrg || !isWhqlCn) {
      return reject(
        `Assinatura não corresponde ao certificado WHQL da Microsoft (esperado CN="${WHQL_EXPECTED_CN}" e O="${WHQL_EXPECTED_O}"; obtido CN="${commonName ?? 'ausente'}", O="${organization}").`
      );
    }

    // WHQL comprova homologação, mas não identifica o fabricante: exige evidência ligada ao pacote
    const hasPinnedHash = opts?.hasPinnedSha256Match === true;
    const rawProvider = typeof opts?.infProvider === 'string' ? opts.infProvider.trim() : '';
    const hasProvider = rawProvider.length > 0;
    const providerMatches = hasProvider && rawProvider.toLowerCase() === expected.toLowerCase();

    if (hasProvider && !providerMatches) {
      return reject(
        `Assinatura WHQL válida, mas Provider do INF ("${rawProvider}") diverge do fabricante esperado ("${expected}").`
      );
    }

    if (!hasPinnedHash && !providerMatches) {
      return reject(
        `Assinatura WHQL requer evidência do fabricante ligada ao pacote (expectedSha256 fixado ou Provider do INF igual a "${expected}").`
      );
    }

    return {
      valid: true,
      status,
      signerSubject,
      commonName,
      organization,
      thumbprint,
      issuer,
      appliedTrustType: 'whql',
      reason: `Assinatura WHQL Valid confirmada (${WHQL_EXPECTED_CN}) com vínculo ao fabricante "${expected}" (${hasPinnedHash && providerMatches ? 'SHA-256 + INF Provider' : hasPinnedHash ? 'SHA-256 fixado' : 'INF Provider'}).`
    };
  }

  return reject(`Publicador O="${organization}" diverge do esperado "${expected}".`);
}

/**
 * Função pura compartilhada para avaliar assinatura Authenticode (modo estrito do fabricante).
 */
export function evaluateAuthenticodeSignature(
  payload: RawAuthenticodePayload,
  expectedPublisher: string
): AuthenticodeEvaluationResult {
  return evaluatePackageSignatureTrust(payload, expectedPublisher, { trustMode: 'vendor' });
}

/**
 * Executa o script PowerShell somente leitura `verify-signature.ps1` (sem shell, argumentos em vetor)
 * e avalia o resultado com `evaluatePackageSignatureTrust`.
 */
export async function verifyFileAuthenticode(
  filePath: string,
  expectedPublisher: string,
  opts?: PackageSignatureTrustOptions
): Promise<AuthenticodeEvaluationResult> {
  const res = await runScriptJson<RawAuthenticodePayload>(
    'verify-signature',
    { FilePath: filePath },
    20000
  );
  return evaluatePackageSignatureTrust(res, expectedPublisher, opts);
}

/**
 * Formata resumo de auditoria da assinatura (tipo de confiança, thumbprint e emissor) para o histórico/log.
 */
export function formatSignatureAuditNote(sig: {
  valid: boolean;
  status: string;
  thumbprint?: string | null;
  issuer?: string | null;
  appliedTrustType?: AppliedSignatureTrust;
}): string {
  const verdict = sig.valid ? 'aceita' : 'rejeitada';
  const trust = sig.appliedTrustType ?? (sig.valid ? 'vendor' : 'rejected');
  const thumb = sig.thumbprint && sig.thumbprint.trim() ? sig.thumbprint.trim() : 'indisponível';
  const issuer = sig.issuer && sig.issuer.trim() ? sig.issuer.trim() : 'indisponível';
  return `Assinatura ${verdict} [confiança=${trust}; status=${sig.status}; thumbprint=${thumb}; emissor=${issuer}]`;
}
