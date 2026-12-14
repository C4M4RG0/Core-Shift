import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const LOTE3_FILES = [
  'src/renderer/pages/CleanupPage.tsx',
  'src/renderer/pages/AppsPage.tsx',
  'src/renderer/pages/DriversPage.tsx',
  'src/renderer/pages/ToolsPage.tsx',
  'src/renderer/components/DeepCleanPreviewTab.tsx',
  'src/renderer/components/deep-clean/DeepCleanControlsPanel.tsx',
  'src/renderer/components/deep-clean/DeepCleanSecondaryPanels.tsx',
  'src/renderer/components/deep-clean/DeepCleanPlanReviewPanel.tsx',
  'src/renderer/components/deep-clean/DeepCleanCandidatesPanel.tsx',
  'src/renderer/components/StorageAnalyzerTab.tsx',
  'src/renderer/components/DebloatInventoryView.tsx',
  'src/renderer/components/EssentialsInstallerTab.tsx',
  'src/renderer/components/AppsUpdaterTab.tsx',
  'src/renderer/components/AppListItemCard.tsx',
  'src/renderer/components/drivers/DriversBackupsPanel.tsx',
  'src/renderer/components/drivers/DriversQueuePanel.tsx',
  'src/renderer/components/drivers/DriverDeviceCard.tsx',
  'src/renderer/components/SystemMaintenanceTab.tsx'
];

describe('Etapa 4 — Lote 3 (Limpar e manter: Limpeza, Debloat, Aplicativos, Drivers e Ferramentas)', () => {
  it('cumpre regras de aceite estáticas em todos os 18 arquivos do Lote 3', () => {
    for (const rel of LOTE3_FILES) {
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

  it('usa Panel, List e Button nos painéis de revisão de plano do Deep Clean, Debloat, Drivers e Manutenção', () => {
    for (const rel of [
      'src/renderer/components/deep-clean/DeepCleanPlanReviewPanel.tsx',
      'src/renderer/components/DebloatInventoryView.tsx',
      'src/renderer/components/drivers/DriversQueuePanel.tsx',
      'src/renderer/components/SystemMaintenanceTab.tsx'
    ]) {
      const src = fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');
      expect(src, `${rel} deve usar Panel`).toContain('Panel');
      expect(src, `${rel} deve usar List`).toContain('List');
      expect(src, `${rel} deve usar Button`).toContain('Button');
    }
  });
});
