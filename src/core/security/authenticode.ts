import { runScriptJson } from './powershell';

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
  organization: string | null;
  thumbprint: string | null;
  issuer: string | null;
  reason: string;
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
 * Função pura compartilhada para avaliar assinatura Authenticode.
 * Aceita SOMENTE quando:
 * 1. status === 'Valid';
 * 2. Subject está presente e não vazio;
 * 3. O atributo `O=` (Organization) é exatamente igual ao publicador esperado
 *    (case-insensitive, após trim). `CN=` nunca substitui `O=`.
 */
export function evaluateAuthenticodeSignature(
  payload: RawAuthenticodePayload,
  expectedPublisher: string
): AuthenticodeEvaluationResult {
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

  if (status !== 'Valid') {
    return {
      valid: false,
      status,
      signerSubject,
      organization,
      thumbprint,
      issuer,
      reason: `Assinatura Authenticode com status inválido (${status}).`
    };
  }

  if (!signerSubject) {
    return {
      valid: false,
      status,
      signerSubject: null,
      organization: null,
      thumbprint,
      issuer,
      reason: 'Certificado do assinante sem campo Subject.'
    };
  }

  if (!expected) {
    return {
      valid: false,
      status,
      signerSubject,
      organization,
      thumbprint,
      issuer,
      reason: 'Publicador esperado não informado para validação.'
    };
  }

  if (!organization) {
    return {
      valid: false,
      status,
      signerSubject,
      organization: null,
      thumbprint,
      issuer,
      reason: 'Subject do certificado não contém atributo O= (Organization) válido.'
    };
  }

  if (organization.toLowerCase() !== expected.toLowerCase()) {
    return {
      valid: false,
      status,
      signerSubject,
      organization,
      thumbprint,
      issuer,
      reason: `Publicador O="${organization}" diverge do esperado "${expected}".`
    };
  }

  return {
    valid: true,
    status,
    signerSubject,
    organization,
    thumbprint,
    issuer,
    reason: `Assinatura Valid confirmada para O="${organization}".`
  };
}

/**
 * Executa o script PowerShell somente leitura `verify-signature.ps1` (sem shell, argumentos em vetor)
 * e avalia o resultado com `evaluateAuthenticodeSignature`.
 */
export async function verifyFileAuthenticode(
  filePath: string,
  expectedPublisher: string
): Promise<AuthenticodeEvaluationResult> {
  const res = await runScriptJson<RawAuthenticodePayload>(
    'verify-signature',
    { FilePath: filePath },
    20000
  );
  return evaluateAuthenticodeSignature(res, expectedPublisher);
}

/**
 * Formata resumo de auditoria da assinatura (thumbprint e emissor) para gravação no histórico.
 */
export function formatSignatureAuditNote(sig: {
  valid: boolean;
  status: string;
  thumbprint?: string | null;
  issuer?: string | null;
}): string {
  const verdict = sig.valid ? 'aceita' : 'rejeitada';
  const thumb = sig.thumbprint && sig.thumbprint.trim() ? sig.thumbprint.trim() : 'indisponível';
  const issuer = sig.issuer && sig.issuer.trim() ? sig.issuer.trim() : 'indisponível';
  return `Assinatura ${verdict} [status=${sig.status}; thumbprint=${thumb}; emissor=${issuer}]`;
}
