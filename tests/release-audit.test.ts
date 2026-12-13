import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { POWERSHELL_SCRIPTS } from '@core/security/powershell';

function walkTsFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkTsFiles(full));
    } else if (/\.(ts|tsx)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

describe('v1.0.0 — Auditoria final de segurança, Fuses e scripts', () => {
  it('não contém flags inseguras (shell: true, nodeIntegration: true, contextIsolation: false, sandbox: false, webSecurity: false) em src/', () => {
    const files = walkTsFiles(path.resolve(process.cwd(), 'src'));
    expect(files.length).toBeGreaterThan(20);

    const forbidden: Array<{ name: string; rx: RegExp }> = [
      { name: 'shell: true', rx: /\bshell\s*:\s*true\b/ },
      { name: 'nodeIntegration: true', rx: /\bnodeIntegration\s*:\s*true\b/ },
      { name: 'contextIsolation: false', rx: /\bcontextIsolation\s*:\s*false\b/ },
      { name: 'sandbox: false', rx: /\bsandbox\s*:\s*false\b/ },
      { name: 'webSecurity: false', rx: /\bwebSecurity\s*:\s*false\b/ },
      { name: 'allowRunningInsecureContent: true', rx: /\ballowRunningInsecureContent\s*:\s*true\b/ }
    ];

    const violations: string[] = [];
    for (const file of files) {
      const raw = fs.readFileSync(file, 'utf8');
      // Remove comentários de bloco e linha para auditar apenas código executável
      const code = raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
      for (const rule of forbidden) {
        if (rule.rx.test(code)) {
          violations.push(`${path.relative(process.cwd(), file)}: ${rule.name}`);
        }
      }
    }
    expect(violations).toEqual([]);
  });

  it('mantém todos os scripts .ps1 registrados em POWERSHELL_SCRIPTS e estritamente somente leitura', () => {
    const scriptsDir = path.resolve(process.cwd(), 'scripts/powershell');
    const diskScripts = fs
      .readdirSync(scriptsDir)
      .filter((f) => f.endsWith('.ps1'))
      .map((f) => f.replace(/\.ps1$/, ''))
      .sort();

    const registered = Object.keys(POWERSHELL_SCRIPTS).sort();
    expect(diskScripts).toEqual(registered);

    const writeCmdlets = /\b(Set-ItemProperty|New-ItemProperty|Remove-ItemProperty|Remove-Item|Stop-Process|Stop-Service|Set-Service|Invoke-WebRequest|Invoke-RestMethod|Start-BitsTransfer)\b/i;
    for (const id of registered) {
      const content = fs.readFileSync(path.join(scriptsDir, `${id}.ps1`), 'utf8');
      expect(content, `Script ${id}.ps1 não pode conter cmdlets de escrita ou rede`).not.toMatch(writeCmdlets);
    }
  });

  it('mantém todos os Electron Fuses obrigatórios configurados em electron-builder.yml', () => {
    const cfg = fs.readFileSync(path.resolve(process.cwd(), 'electron-builder.yml'), 'utf8');
    expect(cfg).toMatch(/asar:\s*true/);
    expect(cfg).toMatch(/runAsNode:\s*false/);
    expect(cfg).toMatch(/enableCookieEncryption:\s*true/);
    expect(cfg).toMatch(/enableNodeOptionsEnvironmentVariable:\s*false/);
    expect(cfg).toMatch(/enableNodeCliInspectArguments:\s*false/);
    expect(cfg).toMatch(/enableEmbeddedAsarIntegrityValidation:\s*true/);
    expect(cfg).toMatch(/onlyLoadAppFromAsar:\s*true/);
    expect(cfg).toMatch(/grantFileProtocolExtraPrivileges:\s*false/);
    expect(cfg).toMatch(/requestedExecutionLevel:\s*asInvoker/);
  });

  it('mantém versão semântica válida no package.json', () => {
    const pkg = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'package.json'), 'utf8')) as {
      version: string;
    };
    expect(pkg.version).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it('mantém proteção anti-conflitos (desinstalação obrigatória da versão anterior) em build/installer.nsh', () => {
    const nsh = fs.readFileSync(path.resolve(process.cwd(), 'build/installer.nsh'), 'utf8');
    expect(nsh).toMatch(/!macro\s+customInit/);
    expect(nsh).toMatch(/UninstallString/);
    expect(nsh).toMatch(/ExecWait/);
    expect(nsh).toMatch(/Abort/);
  });

  it('padroniza o nome da release e mantém draft: true com documentação de assinatura em release.yml', () => {
    const yml = fs.readFileSync(path.resolve(process.cwd(), '.github/workflows/release.yml'), 'utf8');
    expect(yml).toContain('name: CoreShift ${{ github.ref_name }}');
    expect(yml).toMatch(/^\s*draft:\s*true\s*$/m);
    expect(yml).toMatch(/publica[çc][ãa]o manual/i);

    const signingDoc = fs.readFileSync(path.resolve(process.cwd(), 'docs/CODE-SIGNING-WINDOWS.md'), 'utf8');
    expect(signingDoc).toContain('Azure Trusted Signing');
    expect(signingDoc).toContain('electron-builder');
    expect(signingDoc).toContain('GitHub Actions');
  });

  it('fixa todas as GitHub Actions por SHA completo (40 hex) com comentário de versão e permissões mínimas', () => {
    const workflowsDir = path.resolve(process.cwd(), '.github/workflows');
    const workflowFiles = fs.readdirSync(workflowsDir).filter((f) => /\.ya?ml$/.test(f)).sort();
    expect(workflowFiles).toEqual(['ci.yml', 'codeql.yml', 'release.yml']);

    const usesRegex = /^\s*(?:-\s*)?uses:\s*([^\s]+)(?:\s+#\s*(.+))?$/gm;
    const pinnedShaRegex = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_./-]+@[0-9a-f]{40}$/;

    for (const file of workflowFiles) {
      const content = fs.readFileSync(path.join(workflowsDir, file), 'utf8');
      expect(content, `${file} deve declarar permissions explícitas`).toMatch(/^permissions:/m);

      const matches = [...content.matchAll(usesRegex)];
      expect(matches.length, `${file} deve referenciar ao menos uma Action`).toBeGreaterThan(0);

      for (const match of matches) {
        const ref = match[1];
        const versionComment = match[2]?.trim() ?? '';
        expect(ref, `${file} contém action não fixada por SHA completo: ${ref}`).toMatch(pinnedShaRegex);
        expect(versionComment.length, `${file} deve comentar a versão ao lado de ${ref}`).toBeGreaterThan(0);
      }
    }
  });

  it('gera atestação de proveniência SLSA em release.yml e documenta verificação em SECURITY.md', () => {
    const releaseYml = fs.readFileSync(path.resolve(process.cwd(), '.github/workflows/release.yml'), 'utf8');
    expect(releaseYml).toContain('actions/attest-build-provenance@');
    expect(releaseYml).toMatch(/^\s*id-token:\s*write\s*$/m);
    expect(releaseYml).toMatch(/^\s*attestations:\s*write\s*$/m);
    expect(releaseYml).toContain('CoreShift-Setup-*-x64.exe');
    expect(releaseYml).toContain('SHA256SUMS.txt');

    const securityMd = fs.readFileSync(path.resolve(process.cwd(), 'SECURITY.md'), 'utf8');
    expect(securityMd).toContain('gh attestation verify');
    expect(securityMd).toContain('--repo C4M4RG0/Core-Shift');
    expect(securityMd).toContain('npm audit fix --force');
    expect(securityMd).toContain('electron-builder');
  });

  it('mantém Dependabot (npm e github-actions) e CodeQL (JS/TS) configurados', () => {
    const dependabot = fs.readFileSync(path.resolve(process.cwd(), '.github/dependabot.yml'), 'utf8');
    expect(dependabot).toMatch(/package-ecosystem:\s*['"]?npm['"]?/);
    expect(dependabot).toMatch(/package-ecosystem:\s*['"]?github-actions['"]?/);
    expect(dependabot).toMatch(/interval:\s*['"]?weekly['"]?/);

    const codeql = fs.readFileSync(path.resolve(process.cwd(), '.github/workflows/codeql.yml'), 'utf8');
    expect(codeql).toContain('github/codeql-action/init@');
    expect(codeql).toContain('github/codeql-action/analyze@');
    expect(codeql).toContain('javascript-typescript');
    expect(codeql).toMatch(/security-events:\s*write/);
  });
});
