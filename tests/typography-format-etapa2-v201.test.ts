import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  formatBytes,
  formatBytesPerSec,
  formatDecimal,
  formatDurationSec,
  formatFreqMHz,
  formatPercent,
  formatTempC,
  UNAVAILABLE
} from '@renderer/lib/format';

function collectRendererFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectRendererFiles(full));
    } else if (entry.isFile() && /\.(ts|tsx)$/.test(entry.name)) {
      results.push(full);
    }
  }
  return results;
}

describe('v2.0.1 Etapa 2 — Tipografia (cs-display vs mono-num) e formato pt-BR', () => {
  it('garante que nenhum elemento em src/renderer combina cs-display e mono-num', () => {
    const rendererRoot = path.resolve(process.cwd(), 'src/renderer');
    const files = collectRendererFiles(rendererRoot);

    for (const full of files) {
      const rel = path.relative(process.cwd(), full).replace(/\\/g, '/');
      const src = fs.readFileSync(full, 'utf8');
      expect(src, `${rel} não deve combinar cs-display e mono-num`).not.toMatch(
        /className=(?:"[^"]*(?:cs-display[^"]*mono-num|mono-num[^"]*cs-display)[^"]*"|\{`[^`]*(?:cs-display[^`]*mono-num|mono-num[^`]*cs-display)[^`]*`\})/
      );
    }
  });

  it('garante zero toFixed() visível fora das coordenadas SVG de OverviewPage', () => {
    const rendererRoot = path.resolve(process.cwd(), 'src/renderer');
    const files = collectRendererFiles(rendererRoot);

    for (const full of files) {
      const rel = path.relative(process.cwd(), full).replace(/\\/g, '/');
      const src = fs.readFileSync(full, 'utf8');
      const matches = src.match(/\.toFixed\(/g) ?? [];
      if (rel === 'src/renderer/pages/OverviewPage.tsx') {
        // Apenas coordenadas x,y do <polyline> SVG do minigráfico
        expect(matches.length, `${rel} deve conter toFixed apenas nas 2 coordenadas SVG`).toBeLessThanOrEqual(2);
      } else {
        expect(matches.length, `${rel} não deve usar toFixed() para texto visível`).toBe(0);
      }
    }
  });

  it('formatPercent usa vírgula decimal pt-BR e trata nulos, zero e números grandes', () => {
    expect(formatPercent(25.5)).toBe('25,5%');
    expect(formatPercent(25.5, 0)).toBe('26%');
    expect(formatPercent(0)).toBe('0,0%');
    expect(formatPercent(0, 0)).toBe('0%');
    expect(formatPercent(1234.5)).toBe('1.234,5%');
    expect(formatPercent(null)).toBe(UNAVAILABLE);
    expect(formatPercent(undefined)).toBe(UNAVAILABLE);
    expect(formatPercent(Number.NaN)).toBe(UNAVAILABLE);
  });

  it('formatFreqMHz usa vírgula decimal pt-BR em GHz/MHz e trata nulos e zero', () => {
    expect(formatFreqMHz(4210)).toBe('4,21 GHz');
    expect(formatFreqMHz(3693)).toBe('3,69 GHz');
    expect(formatFreqMHz(800)).toBe('800 MHz');
    expect(formatFreqMHz(0)).toBe(UNAVAILABLE);
    expect(formatFreqMHz(-100)).toBe(UNAVAILABLE);
    expect(formatFreqMHz(null)).toBe(UNAVAILABLE);
  });

  it('formatBytes e formatBytesPerSec usam vírgula decimal pt-BR e cobrem 0, MB, GB, TB e nulos', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(3 * 1024 * 1024)).toBe('3,0 MB');
    expect(formatBytes(16 * 1024 ** 3)).toBe('16,0 GB');
    expect(formatBytes(2.5 * 1024 ** 4)).toBe('2,5 TB');
    expect(formatBytes(null)).toBe(UNAVAILABLE);
    expect(formatBytes(-1)).toBe(UNAVAILABLE);

    expect(formatBytesPerSec(0)).toBe('0 B/s');
    expect(formatBytesPerSec(1.5 * 1024 * 1024)).toBe('1,5 MB/s');
    expect(formatBytesPerSec(null)).toBe(UNAVAILABLE);
  });

  it('formatTempC, formatDecimal e formatDurationSec usam vírgula decimal pt-BR', () => {
    expect(formatTempC(16.9)).toBe('16,9 °C');
    expect(formatTempC(0)).toBe('0,0 °C');
    expect(formatTempC(null)).toBe(UNAVAILABLE);

    expect(formatDecimal(12345.67, 2)).toBe('12.345,67');
    expect(formatDecimal(null)).toBe(UNAVAILABLE);

    expect(formatDurationSec(1250, 2)).toBe('1,25 s');
    expect(formatDurationSec(0, 1)).toBe('0,0 s');
    expect(formatDurationSec(null)).toBe(UNAVAILABLE);
  });
});
