import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import { BackupService } from '@core/backup/backup-service';
import type { RegistryReader } from '@core/optimization-engine/registry-reader';
import { CoreDatabase } from '@core/storage/database';
import {
  formatComparisonSummaryPt,
  formatRegistryKeyPath,
  formatRegistryValue,
  truncateRegistryText
} from '@shared/lib/registry-format';
import type { BackupSnapshotRecord, SnapshotComparisonReport } from '@shared/types/backup';
import type { OptimizationDescriptor, RegistryReadResult } from '@shared/types/optimization';
import { SnapshotCompareView, SnapshotItemsView } from '@renderer/components/SnapshotDetailPanels';

describe('v2.0.3 Etapa 2 — Conteúdo de Itens, Comparação ciente de reversão e formatação legível', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('formata chaves e valores legíveis (padrão, vazio, inexistente, DWORD decimal+hex e texto longo)', () => {
    expect(
      formatRegistryKeyPath('HKCU', 'Software\\Classes\\CLSID\\{86ca1aa0}\\InprocServer32', '')
    ).toBe('HKCU\\Software\\Classes\\CLSID\\{86ca1aa0}\\InprocServer32\\(Padrão)');
    expect(
      formatRegistryKeyPath('HKCU', 'Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced', 'HideFileExt')
    ).toBe('HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced\\HideFileExt');

    expect(formatRegistryValue(false, null, 'REG_SZ')).toBe('Não existe');
    expect(formatRegistryValue(true, '', 'REG_SZ')).toBe('(vazio)');
    expect(formatRegistryValue(true, 0, 'REG_DWORD')).toBe('0 (0x0)');
    expect(formatRegistryValue(true, 1, 'REG_DWORD')).toBe('1 (0x1)');
    expect(formatRegistryValue(true, 255, 'REG_DWORD')).toBe('255 (0xff)');
    expect(formatRegistryValue(true, 'GpuPreference=2;', 'REG_SZ')).toBe('GpuPreference=2;');

    const short = truncateRegistryText('curto', 48);
    expect(short).toEqual({ display: 'curto', truncated: false, full: 'curto' });

    const longVal = 'C:\\Program Files\\Muito\\Longo\\Caminho\\Para\\Aplicativo\\Executavel\\app.exe';
    const trunc = truncateRegistryText(longVal, 32);
    expect(trunc.truncated).toBe(true);
    expect(trunc.display.length).toBe(32);
    expect(trunc.display.endsWith('…')).toBe(true);
    expect(trunc.full).toBe(longVal);

    expect(
      formatComparisonSummaryPt({
        matchesApplied: 6,
        matchesOriginal: 0,
        revertedMatchesOriginal: 0,
        revertedReapplied: 0,
        externallyModified: 1,
        readError: 0
      })
    ).toBe('6 iguais ao aplicado e 1 alterada por outro programa.');

    expect(
      formatComparisonSummaryPt({
        matchesApplied: 0,
        matchesOriginal: 0,
        revertedMatchesOriginal: 1,
        revertedReapplied: 1,
        externallyModified: 0,
        readError: 2
      })
    ).toBe('1 revertida no valor original, 1 reaplicada depois da reversão e 2 erros de leitura.');
  });

  it('compareWithCurrent cobre os 7 cenários: ativo igual, ativo alterado, revertido original, revertido reaplicado, padrão vazio, chave inexistente e erro de leitura', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'coreshift-cmp-e2-'));
    tempDirs.push(dir);
    const db = new CoreDatabase(path.join(dir, 'test.db'));
    const backup = new BackupService(db);

    const snap = backup.createSnapshot('Snapshot completo', null, [
      {
        optimizationId: 'opt.active.applied',
        optimizationName: 'Menu clássico (valor padrão vazio)',
        revertedAt: null,
        changes: [
          {
            change: {
              kind: 'registry',
              hive: 'HKCU',
              key: 'Software\\Classes\\CLSID\\{86ca1aa0}\\InprocServer32',
              name: '',
              valueType: 'REG_SZ',
              target: ''
            },
            before: { exists: false, type: null, value: null },
            afterExpected: '',
            revertStrategy: 'delete-value'
          }
        ]
      },
      {
        optimizationId: 'opt.active.external',
        optimizationName: 'Extensões de arquivos (alterada externamente)',
        revertedAt: null,
        changes: [
          {
            change: {
              kind: 'registry',
              hive: 'HKCU',
              key: 'Software\\Test\\Explorer',
              name: 'HideFileExt',
              valueType: 'REG_DWORD',
              target: 0
            },
            before: { exists: true, type: 'REG_DWORD', value: 1 },
            afterExpected: 0,
            revertStrategy: 'restore-value'
          }
        ]
      },
      {
        optimizationId: 'opt.reverted.original',
        optimizationName: 'Revertida no valor original',
        revertedAt: Date.now() - 10_000,
        changes: [
          {
            change: {
              kind: 'registry',
              hive: 'HKCU',
              key: 'Software\\Test\\RevertedOrig',
              name: 'ValOrig',
              valueType: 'REG_DWORD',
              target: 1
            },
            before: { exists: false, type: null, value: null },
            afterExpected: 1,
            revertStrategy: 'delete-value'
          }
        ]
      },
      {
        optimizationId: 'opt.reverted.reapplied',
        optimizationName: 'Revertida e reaplicada',
        revertedAt: Date.now() - 5_000,
        changes: [
          {
            change: {
              kind: 'registry',
              hive: 'HKCU',
              key: 'Software\\Test\\RevertedReapplied',
              name: 'ValReapp',
              valueType: 'REG_DWORD',
              target: 1
            },
            before: { exists: true, type: 'REG_DWORD', value: 0 },
            afterExpected: 1,
            revertStrategy: 'restore-value'
          }
        ]
      },
      {
        optimizationId: 'opt.read.error',
        optimizationName: 'Erro de leitura',
        revertedAt: null,
        changes: [
          {
            change: {
              kind: 'registry',
              hive: 'HKLM',
              key: 'Software\\Test\\Restricted',
              name: 'Protected',
              valueType: 'REG_DWORD',
              target: 1
            },
            before: { exists: true, type: 'REG_DWORD', value: 0 },
            afterExpected: 1,
            revertStrategy: 'restore-value'
          }
        ]
      }
    ]);

    const mockReads: Record<string, RegistryReadResult> = {
      'HKCU\\Software\\Classes\\CLSID\\{86ca1aa0}\\InprocServer32\\': {
        exists: true,
        type: 'REG_SZ',
        value: ''
      },
      'HKCU\\Software\\Test\\Explorer\\HideFileExt': {
        exists: true,
        type: 'REG_DWORD',
        value: 2
      },
      'HKCU\\Software\\Test\\RevertedOrig\\ValOrig': {
        exists: false,
        type: null,
        value: null
      },
      'HKCU\\Software\\Test\\RevertedReapplied\\ValReapp': {
        exists: true,
        type: 'REG_DWORD',
        value: 1
      },
      'HKLM\\Software\\Test\\Restricted\\Protected': {
        exists: false,
        type: null,
        value: null,
        error: 'Acesso negado ao consultar chave.'
      }
    };

    const reader: RegistryReader = {
      read: async (hive, key, name) =>
        mockReads[`${hive}\\${key}\\${name}`] ?? { exists: false, type: null, value: null }
    };

    const cmp = await backup.compareWithCurrent(snap.id, reader);
    expect(cmp.counts).toEqual({
      matchesApplied: 1,
      matchesOriginal: 0,
      revertedMatchesOriginal: 1,
      revertedReapplied: 1,
      externallyModified: 1,
      readError: 1
    });

    // 1. Valor padrão vazio formatado como (Padrão) + Não existe -> (vazio)
    const i1 = cmp.items.find((i) => i.optimizationId === 'opt.active.applied')!;
    expect(i1.keyPath).toBe('HKCU\\Software\\Classes\\CLSID\\{86ca1aa0}\\InprocServer32\\(Padrão)');
    expect(i1.beforeValue).toBe('Não existe');
    expect(i1.appliedValue).toBe('(vazio)');
    expect(i1.currentValue).toBe('(vazio)');
    expect(i1.status).toBe('matches-applied');

    // 2. Ativo alterado externamente com DWORD formatado
    const i2 = cmp.items.find((i) => i.optimizationId === 'opt.active.external')!;
    expect(i2.beforeValue).toBe('1 (0x1)');
    expect(i2.appliedValue).toBe('0 (0x0)');
    expect(i2.currentValue).toBe('2 (0x2)');
    expect(i2.status).toBe('externally-modified');

    // 3. Revertido com valor original (chave inexistente) -> reverted-matches-original
    const i3 = cmp.items.find((i) => i.optimizationId === 'opt.reverted.original')!;
    expect(i3.beforeValue).toBe('Não existe');
    expect(i3.currentValue).toBe('Não existe');
    expect(i3.status).toBe('reverted-matches-original');

    // 4. Revertido e reaplicado -> reverted-reapplied
    const i4 = cmp.items.find((i) => i.optimizationId === 'opt.reverted.reapplied')!;
    expect(i4.status).toBe('reverted-reapplied');

    // 5. Erro de leitura -> read-error com mensagem preservada
    const i5 = cmp.items.find((i) => i.optimizationId === 'opt.read.error')!;
    expect(i5.status).toBe('read-error');
    expect(i5.currentValue).toBe('Não foi possível ler');
    expect(i5.readErrorDetail).toBe('Acesso negado ao consultar chave.');

    db.close();
  });

  it('SnapshotItemsView e SnapshotCompareView renderizam agrupamento, RiskMeter, badges e Restaurar original apenas nos afetados', () => {
    const optDef = {
      id: 'windows.explorer.classic-context-menu',
      name: 'Menu clássico',
      risk: 'safe'
    } as OptimizationDescriptor;
    const optById = new Map<string, OptimizationDescriptor>([[optDef.id, optDef]]);

    const record: BackupSnapshotRecord = {
      id: 'snap-1',
      label: 'Backup',
      createdAt: Date.now(),
      sourceProfile: null,
      optimizationCount: 1,
      revertedCount: 0,
      sha256: 'abc',
      integrityOk: true,
      payload: {
        schemaVersion: 1,
        createdAt: Date.now(),
        label: 'Backup',
        sourceProfile: null,
        entries: [
          {
            optimizationId: optDef.id,
            optimizationName: 'Restaurar menu de contexto clássico no Windows 11',
            revertedAt: null,
            changes: [
              {
                change: {
                  kind: 'registry',
                  hive: 'HKCU',
                  key: 'Software\\Classes\\CLSID\\{86ca1aa0}\\InprocServer32',
                  name: '',
                  valueType: 'REG_SZ',
                  target: ''
                },
                before: { exists: false, type: null, value: null },
                afterExpected: '',
                revertStrategy: 'delete-value'
              }
            ]
          }
        ]
      }
    };

    const itemsHtml = renderToStaticMarkup(
      React.createElement(SnapshotItemsView, {
        record,
        optById,
        onRevertItem: () => {}
      })
    );
    expect(itemsHtml).toContain('Restaurar menu de contexto clássico no Windows 11');
    expect(itemsHtml).toContain('Ativa');
    expect(itemsHtml).toContain('Copiar ID');
    expect(itemsHtml).toContain('(Padrão)');
    expect(itemsHtml).toContain('Não existe');
    expect(itemsHtml).toContain('(vazio)');

    const cmp: SnapshotComparisonReport = {
      snapshotId: 'snap-1',
      checkedAt: Date.now(),
      items: [
        {
          optimizationId: optDef.id,
          optimizationName: 'Restaurar menu de contexto clássico no Windows 11',
          keyPath: 'HKCU\\Software\\Classes\\CLSID\\{86ca1aa0}\\InprocServer32\\(Padrão)',
          beforeValue: 'Não existe',
          appliedValue: '(vazio)',
          currentValue: '(vazio)',
          status: 'matches-applied'
        },
        {
          optimizationId: 'opt.drifted',
          optimizationName: 'Extensões de arquivos',
          keyPath: 'HKCU\\Software\\Test\\HideFileExt',
          beforeValue: '1 (0x1)',
          appliedValue: '0 (0x0)',
          currentValue: '2 (0x2)',
          status: 'externally-modified'
        }
      ],
      counts: {
        matchesApplied: 1,
        matchesOriginal: 0,
        revertedMatchesOriginal: 0,
        revertedReapplied: 0,
        externallyModified: 1,
        readError: 0
      }
    };

    const cmpHtml = renderToStaticMarkup(
      React.createElement(SnapshotCompareView, {
        comparison: cmp,
        optById,
        onRestoreOriginal: () => {}
      })
    );
    expect(cmpHtml).toContain('1 igual ao aplicado e 1 alterada por outro programa.');
    expect(cmpHtml).toContain('Igual ao aplicado');
    expect(cmpHtml).toContain('Alterado por outro programa');
    // Apenas o grupo com diferença recebe o botão "Restaurar original"
    expect((cmpHtml.match(/Restaurar original/g) ?? []).length).toBe(1);
  });
});
