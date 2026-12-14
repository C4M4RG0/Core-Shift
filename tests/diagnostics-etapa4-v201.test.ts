import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { resolveNextSegmentIndex, SegmentedControl } from '@renderer/components/ui';
import { DiagnosticsPage } from '@renderer/pages/DiagnosticsPage';

describe('v2.0.1 Etapa 4 — SegmentedControl e ajustes da tela Diagnóstico', () => {
  it('SegmentedControl renderiza radiogroup, aria-checked, altura 32px, contagem sem parênteses e navega por teclado', () => {
    const options = [
      { value: '1', label: '1d' },
      { value: '7', label: '7d', disabled: true },
      { value: '14', label: '14d', count: 3 },
      { value: '30', label: '30d' }
    ] as const;

    const html = renderToStaticMarkup(
      React.createElement(SegmentedControl, {
        id: 'seg-period',
        label: 'Período',
        options,
        value: '14',
        onChange: () => {}
      })
    );

    expect(html).toContain('role="radiogroup"');
    expect(html).toContain('role="radio"');
    expect(html).toContain('aria-checked="true"');
    expect(html).toContain('h-[32px]');
    expect(html).toContain('Período');
    expect(html).toContain('>3<');
    expect(html).not.toContain('(3)');

    // Navegação por teclado pula a opção desabilitada (índice 1)
    expect(resolveNextSegmentIndex(options, 0, 'ArrowRight')).toBe(2);
    expect(resolveNextSegmentIndex(options, 0, 'ArrowDown')).toBe(2);
    expect(resolveNextSegmentIndex(options, 2, 'ArrowLeft')).toBe(0);
    expect(resolveNextSegmentIndex(options, 2, 'ArrowUp')).toBe(0);
    expect(resolveNextSegmentIndex(options, 0, 'End')).toBe(3);
    expect(resolveNextSegmentIndex(options, 3, 'Home')).toBe(0);
    expect(resolveNextSegmentIndex(options, 0, 'Enter')).toBeNull();
  });

  it('DiagnosticsPage não usa cor de risco no resumo durante carregamento e usa SegmentedControl nos filtros', () => {
    const html = renderToStaticMarkup(React.createElement(DiagnosticsPage));

    // Carregamento inicial (sem report): blocos neutros com aria-busy e sem --danger/--warn
    expect(html).toContain('aria-busy="true"');
    expect(html).not.toContain('text-[var(--danger)]');
    expect(html).not.toContain('text-[var(--warn)]');

    // Aviso reescrito sem rótulo em negrito com dois-pontos
    expect(html).toContain(
      'Os eventos do Windows mostram o que aconteceu e quando. Dois eventos próximos no tempo não provam que um causou o outro.'
    );
    expect(html).not.toContain('Fato observado vs. causa:');

    // Filtros com SegmentedControl e rótulos
    expect(html).toContain('role="radiogroup"');
    expect(html).toContain('Período');
    expect(html).toContain('Exibição');
    expect(html).not.toContain('Agrupados (0)');
  });

  it('AppShell exibe aviso somente leitura na description do PageHeader de Diagnóstico', () => {
    const shell = fs.readFileSync(path.resolve(process.cwd(), 'src/renderer/layouts/AppShell.tsx'), 'utf8');
    expect(shell).toContain("Só leitura: nada é alterado no Windows.");
  });
});
