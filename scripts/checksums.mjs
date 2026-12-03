import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const pkg = JSON.parse(readFileSync(resolve('package.json'), 'utf8'));
const releaseDir = resolve('release', pkg.version);

const files = readdirSync(releaseDir).filter((name) => {
  const full = join(releaseDir, name);
  return statSync(full).isFile() && /\.(exe|msi|zip)$/i.test(name);
});

const lines = files.map((name) => {
  const hash = createHash('sha256').update(readFileSync(join(releaseDir, name))).digest('hex');
  return `${hash}  ${name}`;
});

const outPath = join(releaseDir, 'SHA256SUMS.txt');
writeFileSync(outPath, lines.join('\n') + '\n', 'utf8');
console.log(`Checksums gravados em ${outPath}:\n${lines.join('\n')}`);
