import { describe, expect, it } from 'vitest';
import {
  applySelectionRule,
  buildReadableDuplicateSummary,
  enforceKeepOnePerGroup
} from '@shared/lib/duplicate-selection';
import type { DuplicateFileEntry, DuplicateGroup } from '@shared/types/duplicates';
import { DuplicateThumbnailService } from '@core/duplicates/thumbnail-service';
import { buildCspHeader } from '@main/security/policy';

function makeFile(overrides: Partial<DuplicateFileEntry> & { id: string; path: string }): DuplicateFileEntry {
  return {
    name: 'IMG_0001.jpg',
    dir: 'D:\\Fotos',
    extension: '.jpg',
    sizeBytes: 2_000_000,
    mtimeMs: 1_700_000_000_000,
    ctimeMs: 1_700_000_000_000,
    capturedAtMs: 1_700_000_000_000,
    captureDateUnavailable: false,
    comparedDateMs: 1_700_000_000_000,
    cameraMake: 'Canon',
    cameraModel: 'EOS R6',
    imageWidth: 4000,
    imageHeight: 3000,
    sha256: 'abc123',
    ...overrides
  };
}

describe('v2.1.0 Etapa 5 — Seleção, miniaturas seguras e CSP de Arquivos duplicados', () => {
  it('aplica todas as regras de seleção automática, mantém ao menos 1 arquivo por grupo e ignora grupos Conteúdo diferente', () => {
    const fOldShortLowRes = makeFile({
      id: 'f1',
      path: 'D:\\Fotos\\a.jpg',
      dir: 'D:\\Fotos',
      comparedDateMs: 1_000,
      imageWidth: 1920,
      imageHeight: 1080
    });
    const fNewLongHighRes = makeFile({
      id: 'f2',
      path: 'D:\\Fotos\\Backup\\Viagem\\a.jpg',
      dir: 'D:\\Fotos\\Backup\\Viagem',
      comparedDateMs: 5_000,
      imageWidth: 6000,
      imageHeight: 4000
    });

    const identicalGroup: DuplicateGroup = {
      id: 'g-ident',
      matchSummary: 'Nome + Mesmo tipo',
      contentMatch: 'identical',
      autoSelectable: true,
      reclaimableBytes: 2_000_000,
      totalBytes: 4_000_000,
      fileCount: 2,
      primaryName: 'a.jpg',
      latestDateMs: 5_000,
      extensionGroup: 'images',
      files: [fOldShortLowRes, fNewLongHighRes],
      contentSubgroups: []
    };

    const differentGroup: DuplicateGroup = {
      id: 'g-diff',
      matchSummary: 'Nome + Mesmo tipo',
      contentMatch: 'different',
      autoSelectable: false,
      reclaimableBytes: 0,
      totalBytes: 4_000_000,
      fileCount: 2,
      primaryName: 'b.jpg',
      latestDateMs: 5_000,
      extensionGroup: 'images',
      files: [
        makeFile({ id: 'd1', path: 'D:\\Fotos\\b.jpg', sha256: 'aaa' }),
        makeFile({ id: 'd2', path: 'D:\\Fotos\\b2.jpg', sha256: 'bbb' })
      ],
      contentSubgroups: []
    };

    const groups = [identicalGroup, differentGroup];

    // keep-newest -> mantém f2, marca f1; NUNCA marca d1/d2
    expect(Array.from(applySelectionRule(groups, 'keep-newest'))).toEqual(['f1']);
    // keep-oldest -> mantém f1, marca f2
    expect(Array.from(applySelectionRule(groups, 'keep-oldest'))).toEqual(['f2']);
    // keep-shortest-path -> mantém f1, marca f2
    expect(Array.from(applySelectionRule(groups, 'keep-shortest-path'))).toEqual(['f2']);
    // keep-in-folder -> mantém f2 (em D:\Fotos\Backup), marca f1
    expect(Array.from(applySelectionRule(groups, 'keep-in-folder', 'D:\\Fotos\\Backup'))).toEqual(['f1']);
    // keep-highest-resolution -> mantém f2 (6000x4000), marca f1 (1920x1080)
    expect(Array.from(applySelectionRule(groups, 'keep-highest-resolution'))).toEqual(['f1']);

    // Garantia de manter ao menos 1 arquivo mesmo se tentarem selecionar todos os arquivos do grupo
    const allSelected = new Set(['f1', 'f2', 'd1', 'd2']);
    const enforced = enforceKeepOnePerGroup(groups, allSelected);
    expect(enforced.adjustedGroupIds).toEqual(['g-ident', 'g-diff']);
    expect(enforced.safeSelectedIds.size).toBe(2);
    expect(identicalGroup.files.filter((f) => !enforced.safeSelectedIds.has(f.id)).length).toBeGreaterThanOrEqual(1);
    expect(differentGroup.files.filter((f) => !enforced.safeSelectedIds.has(f.id)).length).toBeGreaterThanOrEqual(1);
  });

  it('serviço de miniatura recusa caminhos fora da sessão atual e respeita limites de cache', async () => {
    const allowed = new Set(['d:\\fotos\\a.jpg', 'd:\\fotos\\b.jpg', 'd:\\fotos\\c.jpg']);
    let loaderCalls = 0;

    const svc = new DuplicateThumbnailService(
      (sid, p) => sid === 'dup-session-1' && allowed.has(p.toLowerCase()),
      async () => {
        loaderCalls += 1;
        return { png: Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), kind: 'image' };
      },
      2 // limite pequeno de cache para testar evicção LRU
    );

    // Recusa caminho fora do resultado da busca
    await expect(svc.getThumbnail('dup-session-1', 'C:\\Windows\\win.ini')).rejects.toThrow(
      /THUMBNAIL_PATH_NOT_IN_SESSION/
    );
    await expect(svc.getThumbnail('dup-outra-sessao', 'D:\\Fotos\\a.jpg')).rejects.toThrow(
      /THUMBNAIL_PATH_NOT_IN_SESSION/
    );
    expect(loaderCalls).toBe(0);

    // Aceita caminhos válidos e retorna data:image/png;base64,...
    const r1 = await svc.getThumbnail('dup-session-1', 'D:\\Fotos\\a.jpg', 128);
    expect(r1.dataUrl).toMatch(/^data:image\/png;base64,/);
    expect(r1.kind).toBe('image');

    // Hit no cache não chama loader de novo
    await svc.getThumbnail('dup-session-1', 'D:\\Fotos\\a.jpg', 128);
    expect(loaderCalls).toBe(1);

    // Evicção LRU mantém cache <= 2
    await svc.getThumbnail('dup-session-1', 'D:\\Fotos\\b.jpg', 128);
    await svc.getThumbnail('dup-session-1', 'D:\\Fotos\\c.jpg', 128);
    expect(svc.cacheSize).toBe(2);
  });

  it('CSP não libera file:// e mantém img-src restrito a self e data:', () => {
    const prodCsp = buildCspHeader(false);
    const devCsp = buildCspHeader(true);
    expect(prodCsp).toContain("img-src 'self' data:");
    expect(prodCsp).not.toContain('file:');
    expect(devCsp).toContain("img-src 'self' data:");
    expect(devCsp).not.toContain('file:');

    const summary = buildReadableDuplicateSummary({
      roots: ['D:\\Fotos'],
      criteria: {
        nameMode: 'ignore-copy-suffix',
        ignoreExtension: false,
        typeMode: 'same-extension',
        useExtensionEquivalences: true,
        dateSource: 'exif-captured',
        dateTolerance: 'ignore',
        sameSize: false,
        sameContent: false
      },
      filters: { includeHiddenOrSystem: false }
    });
    expect(summary).toContain('D:\\Fotos');
    expect(summary).toContain('de qualquer data');
  });
});
