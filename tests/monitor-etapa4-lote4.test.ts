import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const LOTE4_FILES = [
  'src/renderer/pages/HardwarePages.tsx',
  'src/renderer/components/GpuDriversTab.tsx',
  'src/renderer/pages/NetworkPage.tsx',
  'src/renderer/pages/ManagementPages.tsx',
  'src/renderer/pages/BenchmarksPage.tsx',
  'src/renderer/pages/HistoryPage.tsx',
  'src/renderer/pages/SettingsPage.tsx',
  'src/renderer/pages/UnavailablePage.tsx',
  'src/renderer/pages/ProtectionsTab.tsx',
  'src/renderer/pages/SupportBundleTab.tsx',
  'src/renderer/pages/AlertsTab.tsx',
  'src/renderer/pages/UpdatesDriversTab.tsx',
  'src/renderer/pages/DiagnosticsPage.tsx',
  'src/renderer/components/ErrorBoundary.tsx'
];

function collectTsxFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectTsxFiles(full));
    } else if (entry.isFile() && entry.name.endsWith('.tsx')) {
      results.push(full);
    }
  }
  return results;
}

describe('Etapa 4 — Lote 4 (Monitorar e restante) + Limpeza final da Etapa 4', () => {
  it('cumpre regras de aceite estáticas em todos os 14 arquivos do Lote 4', () => {
    for (const rel of LOTE4_FILES) {
      const src = fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');
      expect(src, `${rel} não deve usar className="card"`).not.toMatch(
        /className=(?:"[^"]*\bcard(?:-elevated)?\b|\{`[^`]*\bcard(?:-elevated)?\b)/
      );
      expect(src, `${rel} não deve usar <button> cru`).not.toMatch(/<button\b/);
      expect(src, `${rel} não deve usar style={{}} com cor`).not.toMatch(
        /style=\{\{[^}]*(?:backgroundColor|borderColor|\bcolor\s*:)/
      );
      expect(src, `${rel} não deve usar uppercase`).not.toMatch(/\buppercase\b/);
      expect(src, `${rel} não deve usar "com sucesso"`).not.toMatch(/com sucesso/i);
    }
  });

  it('removeu MetricCard.tsx, StatusBadge.tsx e classes .card / .card-elevated do CSS', () => {
    expect(fs.existsSync(path.resolve(process.cwd(), 'src/renderer/components/MetricCard.tsx'))).toBe(false);
    expect(fs.existsSync(path.resolve(process.cwd(), 'src/renderer/components/StatusBadge.tsx'))).toBe(false);

    const css = fs.readFileSync(path.resolve(process.cwd(), 'src/renderer/styles/index.css'), 'utf8');
    expect(css).not.toMatch(/^\.card\b/m);
    expect(css).not.toMatch(/^\.card-elevated\b/m);
  });

  it('garante zero className="card" em todo src/renderer e zero <button> cru fora de components/ui e Sidebar', () => {
    const rendererRoot = path.resolve(process.cwd(), 'src/renderer');
    const files = collectTsxFiles(rendererRoot);

    for (const full of files) {
      const rel = path.relative(process.cwd(), full).replace(/\\/g, '/');
      const src = fs.readFileSync(full, 'utf8');
      expect(src, `${rel} não deve usar className="card"`).not.toMatch(
        /className=(?:"[^"]*\bcard(?:-elevated)?\b|\{`[^`]*\bcard(?:-elevated)?\b)/
      );

      const allowRawButton =
        rel.startsWith('src/renderer/components/ui/') || rel === 'src/renderer/components/Sidebar.tsx';
      if (!allowRawButton) {
        expect(src, `${rel} não deve usar <button> cru`).not.toMatch(/<button\b/);
      }
    }
  });
});
