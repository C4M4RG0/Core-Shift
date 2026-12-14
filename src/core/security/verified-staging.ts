import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runBinary } from './exec';

export const FILE_TAMPERED_REASON =
  'arquivo alterado após a verificação';

/**
 * Cria um diretório temporário de nome criptograficamente imprevisível por execução
 * e tenta restringir o acesso no Windows via `icacls` (sem shell, SIDs independentes de idioma).
 */
export async function createRestrictedStagingDir(
  prefix: string,
  opts?: { applyWindowsAcl?: boolean }
): Promise<string> {
  const safePrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32) || 'coreshift-stage';
  const entropy = crypto.randomBytes(12).toString('hex');
  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), `${safePrefix}-${entropy}-`));

  try {
    await fs.promises.chmod(dir, 0o700);
  } catch {
    // Em NTFS no Windows chmod é no-op parcial; ACL é aplicada abaixo
  }

  const shouldApplyAcl =
    opts?.applyWindowsAcl ?? (process.platform === 'win32' && !process.env.VITEST);

  if (shouldApplyAcl) {
    try {
      const username = os.userInfo().username;
      if (username && /^[A-Za-z0-9._\-\s\\]+$/.test(username)) {
        // *S-1-5-18 = SYSTEM; *S-1-5-32-544 = Builtin Administrators (independente do idioma do Windows)
        await runBinary(
          'icacls',
          [
            dir,
            '/inheritance:r',
            '/grant:r',
            `${username}:(OI)(CI)F`,
            '*S-1-5-18:(OI)(CI)F',
            '*S-1-5-32-544:(OI)(CI)F'
          ],
          { timeoutMs: 5000, encoding: 'oem' }
        );
      }
    } catch {
      // Best-effort quando o Windows/política local não permitir alteração de ACL
    }
  }

  return dir;
}

/**
 * Calcula o hash SHA-256 em streaming (adequado para instaladores grandes de GPU/drivers).
 */
export function computeFileSha256(filePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('error', reject);
    stream.on('end', () => resolve(hash.digest('hex').toLowerCase()));
  });
}

/**
 * Recalcula o SHA-256 imediatamente antes da execução e valida contra o hash congelado na verificação.
 */
export async function verifySha256BeforeExecution(
  filePath: string,
  expectedSha256: string,
  computeFn: (p: string) => Promise<string> = computeFileSha256
): Promise<{ ok: boolean; actualSha256: string | null }> {
  try {
    const actual = (await computeFn(filePath)).trim().toLowerCase();
    const expected = expectedSha256.trim().toLowerCase();
    return {
      ok: Boolean(actual && expected && actual === expected),
      actualSha256: actual || null
    };
  } catch {
    return { ok: false, actualSha256: null };
  }
}

/**
 * Remove com segurança o diretório temporário de staging (sucesso, falha ou cancelamento).
 * Nunca remove diretórios de backup externos.
 */
export function cleanupStagingDir(stagingDir: string | null | undefined): void {
  if (!stagingDir) return;
  try {
    fs.rmSync(stagingDir, { recursive: true, force: true });
  } catch {
    // best-effort cleanup
  }
}
