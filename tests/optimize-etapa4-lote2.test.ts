import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const LOTE2_FILES = [
  'src/renderer/pages/OptimizationsPage.tsx',
  'src/renderer/pages/GamingPage.tsx',
  'src/renderer/pages/PowerPage.tsx',
  'src/renderer/pages/ServicesPage.tsx',
  'src/renderer/pages/StartupPage.tsx'
];

describe('Etapa 4 — Lote 2 (Otimizar: Otimizações, Gaming, Energia, Privacidade, Serviços e Inicialização)', () => {
  it('cumpre regras de aceite estáticas em todas as telas do Lote 2 (sem card, sem <button> cru, sem style com cor, sem uppercase, sem "com sucesso")', () => {
    for (const rel of LOTE2_FILES) {
      const src = fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');
      expect(src, `${rel} não deve usar className="card"`).not.toMatch(/\bcard(?:-elevated)?\b/);
      expect(src, `${rel} não deve usar <button> cru`).not.toMatch(/<button\b/);
      expect(src, `${rel} não deve usar style={{}} com cor`).not.toMatch(
        /style=\{\{[^}]*(?:backgroundColor|borderColor|\bcolor\s*:)/
      );
      expect(src, `${rel} não deve usar uppercase`).not.toMatch(/\buppercase\b/);
      expect(src, `${rel} não deve usar "com sucesso"`).not.toMatch(/com sucesso/i);
      expect(src, `${rel} não deve importar MetricCard`).not.toContain('MetricCard');
      expect(src, `${rel} não deve importar StatusBadge legado`).not.toContain('StatusBadge');
    }
  });

  it('usa RiskMeter, ChangeNote e StateBadge em todas as telas que modificam o sistema (Otimizações, Gaming, Serviços e Inicialização)', () => {
    for (const rel of [
      'src/renderer/pages/OptimizationsPage.tsx',
      'src/renderer/pages/GamingPage.tsx',
      'src/renderer/pages/ServicesPage.tsx',
      'src/renderer/pages/StartupPage.tsx'
    ]) {
      const src = fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');
      expect(src, `${rel} deve usar RiskMeter`).toContain('RiskMeter');
      expect(src, `${rel} deve usar ChangeNote`).toContain('ChangeNote');
      expect(src, `${rel} deve usar StateBadge`).toContain('StateBadge');
    }
  });

  it('renderiza perfis de otimização como List/ListRow selecionável em vez de grade de cards', () => {
    const src = fs.readFileSync(
      path.resolve(process.cwd(), 'src/renderer/pages/OptimizationsPage.tsx'),
      'utf8'
    );
    expect(src).toContain('ariaLabel="Perfis predefinidos de otimização"');
    expect(src).not.toContain('lg:grid-cols-5');
  });
});
