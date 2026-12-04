import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

/**
 * Verifica integridade SHA-256 dos artefatos listados em SHA256SUMS.txt.
 */
export function verifyReleaseDir(releaseDir) {
  const sumsPath = join(releaseDir, 'SHA256SUMS.txt');
  if (!existsSync(sumsPath)) {
    return { ok: false, errors: [`Arquivo não encontrado: ${sumsPath}`], checked: [] };
  }

  const lines = readFileSync(sumsPath, 'utf8')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length === 0) {
    return { ok: false, errors: ['SHA256SUMS.txt está vazio.'], checked: [] };
  }

  const errors = [];
  const checked = [];

  for (const line of lines) {
    const match = line.match(/^([a-fA-F0-9]{64})\s+(.+)$/);
    if (!match) {
      errors.push(`Linha inválida em SHA256SUMS.txt: ${line}`);
      continue;
    }
    const expected = match[1].toLowerCase();
    const fileName = match[2].trim();
    const filePath = join(releaseDir, fileName);

    if (!existsSync(filePath)) {
      errors.push(`Artefato ausente: ${fileName}`);
      continue;
    }

    const actual = createHash('sha256').update(readFileSync(filePath)).digest('hex').toLowerCase();
    if (actual !== expected) {
      errors.push(`Hash divergente para ${fileName}: esperado ${expected}, obtido ${actual}`);
    } else {
      checked.push({ fileName, sha256: actual });
    }
  }

  return { ok: errors.length === 0 && checked.length > 0, errors, checked };
}

// Execução direta via CLI (`npm run verify:release`)
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const pkg = JSON.parse(readFileSync(resolve('package.json'), 'utf8'));
  const dir = resolve('release', pkg.version);
  const res = verifyReleaseDir(dir);
  if (!res.ok) {
    console.error(`Falha na verificação de release (${dir}):\n - ${res.errors.join('\n - ')}`);
    process.exit(1);
  }
  console.log(`Release v${pkg.version} verificada com sucesso (${res.checked.length} artefato(s)):`);
  for (const item of res.checked) {
    console.log(`  OK  ${item.fileName}  (${item.sha256})`);
  }
}
