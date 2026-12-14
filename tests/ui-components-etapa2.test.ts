import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  Button,
  ChangeNote,
  Checkbox,
  EmptyState,
  List,
  ListRow,
  PageHeader,
  Panel,
  resolveNextTabIndex,
  RiskMeter,
  Select,
  StateBadge,
  Switch,
  Tabs,
  TextField,
  Toast
} from '@renderer/components/ui';
import type { OptimizationState, RiskLevel } from '@shared/types/optimization';

describe('v2.0.0 Etapa 2 — Componentes base de UI e medidor de risco', () => {
  it('Button renderiza variantes, tamanhos, aria-busy, foco visível e title quando desabilitado com motivo', () => {
    const primaryHtml = renderToStaticMarkup(
      React.createElement(Button, { variant: 'primary', size: 'md' }, 'Aplicar')
    );
    expect(primaryHtml).toContain('bg-[var(--fill-primary)]');
    expect(primaryHtml).toContain('text-[var(--on-primary)]');
    expect(primaryHtml).toContain('cs-focus-ring');
    expect(primaryHtml).toContain('Aplicar');

    const loadingHtml = renderToStaticMarkup(
      React.createElement(
        Button,
        { variant: 'danger', size: 'sm', loading: true, disabledReason: 'Aguarde a fila terminar' },
        'Remover'
      )
    );
    expect(loadingHtml).toContain('aria-busy="true"');
    expect(loadingHtml).toContain('disabled=""');
    expect(loadingHtml).toContain('title="Aguarde a fila terminar"');
    expect(loadingHtml).toContain('bg-[var(--danger-fill)]');
  });

  it('TextField, Select, Checkbox e Switch exibem rótulo visível, foco visível, papéis ARIA e erro inline', () => {
    const tfHtml = renderToStaticMarkup(
      React.createElement(TextField, {
        id: 'tf-host',
        label: 'Destino de ping',
        error: 'Informe um IPv4 ou hostname válido'
      })
    );
    expect(tfHtml).toContain('<label for="tf-host"');
    expect(tfHtml).toContain('Destino de ping');
    expect(tfHtml).toContain('aria-invalid="true"');
    expect(tfHtml).toContain('role="alert"');
    expect(tfHtml).toContain('cs-focus-ring');

    const selHtml = renderToStaticMarkup(
      React.createElement(Select, {
        id: 'sel-mode',
        label: 'Modo de varredura',
        options: [
          { value: 'quick', label: 'Rápida' },
          { value: 'deep', label: 'Profunda' }
        ],
        error: 'Selecione um modo'
      })
    );
    expect(selHtml).toContain('<label for="sel-mode"');
    expect(selHtml).toContain('aria-invalid="true"');
    expect(selHtml).toContain('Profunda');
    expect(selHtml).toContain('cs-focus-ring');

    const cbHtml = renderToStaticMarkup(
      React.createElement(Checkbox, {
        id: 'cb-confirm',
        label: 'Criar ponto de restauração',
        error: 'Confirmação obrigatória'
      })
    );
    expect(cbHtml).toContain('type="checkbox"');
    expect(cbHtml).toContain('for="cb-confirm"');
    expect(cbHtml).toContain('role="alert"');
    expect(cbHtml).toContain('cs-focus-ring');

    const swHtml = renderToStaticMarkup(
      React.createElement(Switch, {
        id: 'sw-motion',
        label: 'Reduzir movimento',
        checked: true,
        onChange: () => {}
      })
    );
    expect(swHtml).toContain('role="switch"');
    expect(swHtml).toContain('aria-checked="true"');
    expect(swHtml).toContain('aria-labelledby="sw-motion-label"');
    expect(swHtml).toContain('cs-focus-ring');
  });

  it('Tabs renderiza tablist, aria-selected, foco visível e navega por setas/Home/End pulando abas desabilitadas', () => {
    const items = [
      { id: 'cpu', label: 'Processador' },
      { id: 'gpu', label: 'Placa de vídeo', disabled: true },
      { id: 'ram', label: 'Memória RAM', count: 2 },
      { id: 'disk', label: 'Armazenamento' }
    ] as const;

    const html = renderToStaticMarkup(
      React.createElement(Tabs, {
        ariaLabel: 'Abas de Hardware',
        items,
        activeId: 'cpu',
        onChange: () => {}
      })
    );
    expect(html).toContain('role="tablist"');
    expect(html).toContain('aria-label="Abas de Hardware"');
    expect(html).toContain('role="tab"');
    expect(html).toContain('aria-selected="true"');
    expect(html).toContain('cs-focus-ring');

    // Navegação por teclado pula a aba desabilitada (índice 1)
    expect(resolveNextTabIndex(items, 0, 'ArrowRight')).toBe(2);
    expect(resolveNextTabIndex(items, 2, 'ArrowLeft')).toBe(0);
    expect(resolveNextTabIndex(items, 0, 'End')).toBe(3);
    expect(resolveNextTabIndex(items, 3, 'Home')).toBe(0);
    expect(resolveNextTabIndex(items, 0, 'Enter')).toBeNull();
  });

  it('RiskMeter cobre os 4 níveis com 4 barras 4x12px, rótulo textual e aria-label acessível', () => {
    const cases: Array<{ level: RiskLevel; label: string; aria: string; colorVar: string; filled: number }> = [
      { level: 'safe', label: 'Segura', aria: 'Risco seguro, 1 de 4', colorVar: 'var(--risk-safe)', filled: 1 },
      { level: 'moderate', label: 'Moderada', aria: 'Risco moderado, 2 de 4', colorVar: 'var(--risk-moderate)', filled: 2 },
      { level: 'advanced', label: 'Avançada', aria: 'Risco avançado, 3 de 4', colorVar: 'var(--risk-advanced)', filled: 3 },
      { level: 'experimental', label: 'Experimental', aria: 'Risco experimental, 4 de 4', colorVar: 'var(--risk-experimental)', filled: 4 }
    ];

    for (const c of cases) {
      const html = renderToStaticMarkup(React.createElement(RiskMeter, { level: c.level }));
      expect(html).toContain('role="img"');
      expect(html).toContain(`aria-label="${c.aria}"`);
      expect(html).toContain(c.label);
      expect(html).toContain('w-[4px] h-[12px]');
      expect(html).toContain('gap-[2px]');
      const filledMatches = html.match(new RegExp(`background-color:${c.colorVar.replace(/[()]/g, '\\$&')}`, 'g')) ?? [];
      expect(filledMatches).toHaveLength(c.filled);
    }
  });

  it('StateBadge cobre todos os 5 estados e remove o rótulo antigo "Padrão / Não aplicada"', () => {
    const cases: Array<{ state: OptimizationState; label: string }> = [
      { state: 'applied', label: 'Aplicada' },
      { state: 'not-applied', label: 'Não aplicada' },
      { state: 'partial', label: 'Parcial' },
      { state: 'unknown', label: 'Não detectada' },
      { state: 'incompatible', label: 'Incompatível' }
    ];

    for (const c of cases) {
      const html = renderToStaticMarkup(React.createElement(StateBadge, { state: c.state }));
      expect(html).toContain(c.label);
      expect(html).not.toContain('Padrão / Não aplicada');
    }
  });

  it('ChangeNote exibe Reversível, Exige reinício e marca Não reversível / Reduz a proteção em vermelho', () => {
    const safeNote = renderToStaticMarkup(
      React.createElement(ChangeNote, { reversible: true, restart: 'reboot' })
    );
    expect(safeNote).toContain('Reversível');
    expect(safeNote).toContain('Exige reinício');

    const dangerNote = renderToStaticMarkup(
      React.createElement(ChangeNote, { reversible: false, reducesProtection: true })
    );
    expect(dangerNote).toContain('Não reversível');
    expect(dangerNote).toContain('Reduz a proteção');
    expect(dangerNote).toContain('text-[var(--risk-experimental)]');
  });

  it('PageHeader, List/ListRow, Panel, EmptyState e Toast renderizam estrutura semântica e foco visível', () => {
    const headerHtml = renderToStaticMarkup(
      React.createElement(PageHeader, {
        title: 'Otimizações',
        description: 'Ajustes reversíveis com backup automático',
        actions: React.createElement(Button, { variant: 'primary' }, 'Aplicar selecionadas')
      })
    );
    expect(headerHtml).toContain('cs-display');
    expect(headerHtml).toContain('text-[22px]');
    expect(headerHtml).toContain('Otimizações');

    const listHtml = renderToStaticMarkup(
      React.createElement(
        List,
        { ariaLabel: 'Lista de ajustes' },
        React.createElement(ListRow, { selected: true }, 'Item 1'),
        React.createElement(ListRow, null, 'Item 2')
      )
    );
    expect(listHtml).toContain('role="list"');
    expect(listHtml).toContain('role="listitem"');
    expect(listHtml).toContain('divide-y');

    const panelHtml = renderToStaticMarkup(
      React.createElement(Panel, { title: 'Telemetria' }, 'Conteúdo')
    );
    expect(panelHtml).toContain('rounded-[var(--radius-container)]');
    expect(panelHtml).toContain('Telemetria');

    const emptyHtml = renderToStaticMarkup(
      React.createElement(EmptyState, {
        title: 'Nenhuma captura salva',
        description: 'Crie uma captura inicial para comparar alterações futuras.',
        actionLabel: 'Capturar inventário',
        onAction: () => {}
      })
    );
    expect(emptyHtml).toContain('Nenhuma captura salva');
    expect(emptyHtml).toContain('Capturar inventário');

    const toastHtml = renderToStaticMarkup(
      React.createElement(Toast, {
        message: 'Ponto de restauração criado',
        tone: 'safe',
        onDismiss: () => {}
      })
    );
    expect(toastHtml).toContain('role="status"');
    expect(toastHtml).toContain('aria-live="polite"');
    expect(toastHtml).toContain('Ponto de restauração criado');
    expect(toastHtml).toContain('aria-label="Fechar aviso"');
  });
});
