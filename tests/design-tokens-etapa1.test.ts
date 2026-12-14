import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { SettingsStore } from '@core/storage/settings';
import {
  ACCENT_PALETTE,
  DEFAULT_ACCENT,
  DEFAULT_SETTINGS,
  migrateAccentColor
} from '@shared/constants/app';

const cleanupPaths: string[] = [];

afterEach(() => {
  while (cleanupPaths.length > 0) {
    const p = cleanupPaths.pop()!;
    try {
      rmSync(p, { recursive: true, force: true });
    } catch {
      // ignore
    }
  }
});

function parseHexRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16)
  ];
}

function relativeLuminance(hex: string): number {
  const [r, g, b] = parseHexRgb(hex).map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

function contrastRatio(fgHex: string, bgHex: string): number {
  const l1 = relativeLuminance(fgHex);
  const l2 = relativeLuminance(bgHex);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

function extractCssBlockTokens(css: string, headerRx: RegExp): Record<string, string> {
  const match = headerRx.exec(css);
  if (!match) throw new Error(`Bloco CSS não encontrado para ${headerRx}`);
  const start = match.index + match[0].length;
  const end = css.indexOf('}', start);
  const body = css.slice(start, end);
  const tokens: Record<string, string> = {};
  for (const line of body.split(/\r?\n/)) {
    const m = line.match(/^\s*(--[a-z0-9-]+)\s*:\s*([^;]+);/i);
    if (m) tokens[m[1]!] = m[2]!.trim();
  }
  return tokens;
}

function walkRendererTsx(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkRendererTsx(full));
    else if (entry.name.endsWith('.tsx')) out.push(full);
  }
  return out;
}

describe('v2.0.0 Etapa 1 — Tokens de design, contraste WCAG AA (4,5:1) e migração de acento', () => {
  it('garante contraste WCAG AA (>= 4,5:1) para todos os pares de texto, risco e botão nos temas escuro e claro', () => {
    const css = readFileSync(resolve(process.cwd(), 'src/renderer/styles/index.css'), 'utf8');
    const dark = extractCssBlockTokens(css, /:root,\s*\[data-theme='dark'\]\s*\{/);
    const light = extractCssBlockTokens(css, /\[data-theme='light'\]\s*\{/);

    // Escuro: textos sobre base, surface e elevated
    for (const bgKey of ['--bg-base', '--bg-surface', '--bg-elevated'] as const) {
      for (const fgKey of ['--text-primary', '--text-secondary', '--text-muted', '--accent'] as const) {
        const ratio = contrastRatio(dark[fgKey]!, dark[bgKey]!);
        expect(ratio, `Escuro ${fgKey} (${dark[fgKey]}) sobre ${bgKey} (${dark[bgKey]}) = ${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(4.5);
      }
    }
    // Escuro: cores de risco sobre base e surface
    for (const bgKey of ['--bg-base', '--bg-surface'] as const) {
      for (const riskKey of ['--risk-safe', '--risk-moderate', '--risk-advanced', '--risk-experimental'] as const) {
        const ratio = contrastRatio(dark[riskKey]!, dark[bgKey]!);
        expect(ratio, `Escuro ${riskKey} (${dark[riskKey]}) sobre ${bgKey} (${dark[bgKey]}) = ${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(4.5);
      }
    }
    // Escuro: botão principal e destrutivo
    expect(contrastRatio(dark['--on-primary']!, dark['--fill-primary']!)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(dark['--on-danger']!, dark['--danger-fill']!)).toBeGreaterThanOrEqual(4.5);

    // Claro: textos, acento e cores de risco sobre base, surface e elevated
    for (const bgKey of ['--bg-base', '--bg-surface', '--bg-elevated'] as const) {
      for (const fgKey of [
        '--text-primary',
        '--text-secondary',
        '--text-muted',
        '--accent',
        '--risk-safe',
        '--risk-moderate',
        '--risk-advanced',
        '--risk-experimental'
      ] as const) {
        const ratio = contrastRatio(light[fgKey]!, light[bgKey]!);
        expect(ratio, `Claro ${fgKey} (${light[fgKey]}) sobre ${bgKey} (${light[bgKey]}) = ${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(4.5);
      }
    }
    // Claro: botão principal e destrutivo
    expect(contrastRatio(light['--on-primary']!, light['--fill-primary']!)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(light['--on-danger']!, light['--danger-fill']!)).toBeGreaterThanOrEqual(4.5);

    // Sem --sidebar-shadow e com .cs-display + raios definidos
    expect(css).not.toContain('--sidebar-shadow');
    expect(css).toContain('.cs-display');
    expect(css).toContain('--radius-control: 4px');
    expect(css).toContain('--radius-container: 8px');
  });

  it('garante zero hex de cor, zero rgba() fixo e zero fonte abaixo de 11px nos arquivos .tsx do renderer', () => {
    const rendererDir = resolve(process.cwd(), 'src/renderer');
    const files = walkRendererTsx(rendererDir);
    expect(files.length).toBeGreaterThan(15);

    const hexViolations: string[] = [];
    const rgbaViolations: string[] = [];
    const tinyFontViolations: string[] = [];

    for (const file of files) {
      const rel = relative(process.cwd(), file);
      const lines = readFileSync(file, 'utf8').split(/\r?\n/);
      lines.forEach((line, idx) => {
        if (/#[0-9a-fA-F]{3,8}\b/.test(line)) hexViolations.push(`${rel}:${idx + 1}`);
        if (/rgba\s*\(/.test(line)) rgbaViolations.push(`${rel}:${idx + 1}`);
        if (/\btext-\[(?:9|10|10\.5)px\]/.test(line)) tinyFontViolations.push(`${rel}:${idx + 1}`);
      });
    }

    expect(hexViolations).toEqual([]);
    expect(rgbaViolations).toEqual([]);
    expect(tinyFontViolations).toEqual([]);

    // Fallback de versão '1.3.4' removido de AppShell.tsx
    const appShell = readFileSync(resolve(process.cwd(), 'src/renderer/layouts/AppShell.tsx'), 'utf8');
    expect(appShell).not.toContain('1.3.4');

    // Fundo da janela acompanha o tema salvo em main-window.ts
    const mainWin = readFileSync(resolve(process.cwd(), 'src/main/windows/main-window.ts'), 'utf8');
    expect(mainWin).not.toContain('#0b0e14');
    expect(mainWin).toContain('resolveWindowBackgroundColor');
  });

  it('migra o acento antigo (#2dd4bf) e cores removidas (verde/âmbar/vermelho) para #6EA8FE preservando outras escolhas', () => {
    expect(DEFAULT_SETTINGS.accent).toBe('#6EA8FE');
    const paletteIds = ACCENT_PALETTE.map((p) => p.id);
    expect(paletteIds).not.toContain('green');
    expect(paletteIds).not.toContain('amber');
    expect(paletteIds).not.toContain('red');

    // Antigo padrão e cores removidas migram
    expect(migrateAccentColor('#2dd4bf')).toBe(DEFAULT_ACCENT);
    expect(migrateAccentColor('#4ade80')).toBe(DEFAULT_ACCENT);
    expect(migrateAccentColor('#f5a524')).toBe(DEFAULT_ACCENT);
    expect(migrateAccentColor('#f43f5e')).toBe(DEFAULT_ACCENT);

    // Outras escolhas preservadas
    expect(migrateAccentColor('#8b5cf6')).toBe('#8b5cf6');
    expect(migrateAccentColor('#ec4899')).toBe('#ec4899');

    // Persistência real via SettingsStore migra sem erro
    const dir = mkdtempSync(join(tmpdir(), 'coreshift-accent-mig-'));
    cleanupPaths.push(dir);
    const settingsFile = join(dir, 'settings.json');
    writeFileSync(settingsFile, JSON.stringify({ ...DEFAULT_SETTINGS, accent: '#2dd4bf' }), 'utf8');
    const store = new SettingsStore(settingsFile);
    expect(store.get().accent).toBe(DEFAULT_ACCENT);

    // Escolha preservada no SettingsStore
    writeFileSync(settingsFile, JSON.stringify({ ...DEFAULT_SETTINGS, accent: '#8b5cf6' }), 'utf8');
    const storePreserved = new SettingsStore(settingsFile);
    expect(storePreserved.get().accent).toBe('#8b5cf6');
  });
});
