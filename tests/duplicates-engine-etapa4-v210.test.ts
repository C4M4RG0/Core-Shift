import { linkSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { lstat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildNameKey, normalizeExtension, stripCopySuffix } from '@core/duplicates/criteria';
import { parseJpegExifBuffer, readJpegExifMetadata } from '@core/duplicates/exif-reader';
import { DuplicatesService, validateDuplicateRoots } from '@core/duplicates/duplicates-service';
import type { DuplicateCriteria } from '@shared/types/duplicates';

const tempDirs: string[] = [];

function createTempTree(): string {
  const dir = mkdtempSync(join(tmpdir(), 'coreshift-dup-e4-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      // ignore cleanup errors on Windows
    }
  }
});

/**
 * Constrói uma fixture JPEG real e válida contendo cabeçalho APP1 EXIF (little-endian `II`)
 * com Make, Model, DateTimeOriginal, PixelXDimension, PixelYDimension + payload único.
 */
function buildRealJpegFixture(opts: {
  make: string;
  model: string;
  dateTimeOriginal: string;
  width: number;
  height: number;
  payloadSeed: string;
}): Buffer {
  const makeBuf = Buffer.from(`${opts.make}\0`, 'ascii');
  const modelBuf = Buffer.from(`${opts.model}\0`, 'ascii');
  const dateBuf = Buffer.from(`${opts.dateTimeOriginal}\0`, 'ascii');

  // TIFF layout (offset 0 = início do cabeçalho TIFF):
  // 0..7: TIFF header ('II', 42, ifd0Offset=8)
  // 8..51: IFD0 (3 entries: Make, Model, ExifIFDPointer) + nextIFD=0 -> 2 + 3*12 + 4 = 42 bytes -> ends at 50
  const ifd0Offset = 8;
  const ifd0Size = 2 + 3 * 12 + 4; // 42
  const makeOffset = ifd0Offset + ifd0Size; // 50
  const modelOffset = makeOffset + makeBuf.length;
  const exifIfdOffset = modelOffset + modelBuf.length;
  const exifIfdSize = 2 + 3 * 12 + 4; // 42 (DateTimeOriginal, PixelXDimension, PixelYDimension)
  const dateOffset = exifIfdOffset + exifIfdSize;
  const tiffLen = dateOffset + dateBuf.length;

  const tiff = Buffer.alloc(tiffLen);
  tiff.write('II', 0, 'ascii');
  tiff.writeUInt16LE(42, 2);
  tiff.writeUInt32LE(ifd0Offset, 4);

  // IFD0
  let p = ifd0Offset;
  tiff.writeUInt16LE(3, p);
  p += 2;
  // Make (0x010F, ASCII=2)
  tiff.writeUInt16LE(0x010f, p);
  tiff.writeUInt16LE(2, p + 2);
  tiff.writeUInt32LE(makeBuf.length, p + 4);
  tiff.writeUInt32LE(makeOffset, p + 8);
  p += 12;
  // Model (0x0110, ASCII=2)
  tiff.writeUInt16LE(0x0110, p);
  tiff.writeUInt16LE(2, p + 2);
  tiff.writeUInt32LE(modelBuf.length, p + 4);
  tiff.writeUInt32LE(modelOffset, p + 8);
  p += 12;
  // ExifIFDPointer (0x8769, LONG=4)
  tiff.writeUInt16LE(0x8769, p);
  tiff.writeUInt16LE(4, p + 2);
  tiff.writeUInt32LE(1, p + 4);
  tiff.writeUInt32LE(exifIfdOffset, p + 8);
  p += 12;
  tiff.writeUInt32LE(0, p); // next IFD

  makeBuf.copy(tiff, makeOffset);
  modelBuf.copy(tiff, modelOffset);

  // ExifIFD
  p = exifIfdOffset;
  tiff.writeUInt16LE(3, p);
  p += 2;
  // DateTimeOriginal (0x9003, ASCII=2)
  tiff.writeUInt16LE(0x9003, p);
  tiff.writeUInt16LE(2, p + 2);
  tiff.writeUInt32LE(dateBuf.length, p + 4);
  tiff.writeUInt32LE(dateOffset, p + 8);
  p += 12;
  // PixelXDimension (0xA002, LONG=4)
  tiff.writeUInt16LE(0xa002, p);
  tiff.writeUInt16LE(4, p + 2);
  tiff.writeUInt32LE(1, p + 4);
  tiff.writeUInt32LE(opts.width, p + 8);
  p += 12;
  // PixelYDimension (0xA003, LONG=4)
  tiff.writeUInt16LE(0xa003, p);
  tiff.writeUInt16LE(4, p + 2);
  tiff.writeUInt32LE(1, p + 4);
  tiff.writeUInt32LE(opts.height, p + 8);
  p += 12;
  tiff.writeUInt32LE(0, p);

  dateBuf.copy(tiff, dateOffset);

  const exifHeader = Buffer.from('Exif\0\0', 'ascii');
  const app1Payload = Buffer.concat([exifHeader, tiff]);
  const app1Header = Buffer.alloc(4);
  app1Header[0] = 0xff;
  app1Header[1] = 0xe1;
  app1Header.writeUInt16BE(app1Payload.length + 2, 2);

  const soi = Buffer.from([0xff, 0xd8]);
  const sosAndData = Buffer.concat([Buffer.from([0xff, 0xda, 0x00, 0x04, 0x00, 0x00]), Buffer.from(opts.payloadSeed)]);
  const eoi = Buffer.from([0xff, 0xd9]);

  return Buffer.concat([soi, app1Header, app1Payload, sosAndData, eoi]);
}

const BASE_CRITERIA: DuplicateCriteria = {
  nameMode: 'off',
  ignoreExtension: false,
  typeMode: 'off',
  useExtensionEquivalences: false,
  dateSource: 'modified',
  dateTolerance: 'ignore',
  sameSize: false,
  sameContent: false
};

describe('v2.1.0 Etapa 4 — Motor de busca de arquivos duplicados', () => {
  it('normaliza sufixos de cópia e equivalências de extensão corretamente', () => {
    expect(stripCopySuffix('arquivo (1)')).toBe('arquivo');
    expect(stripCopySuffix('arquivo - Cópia')).toBe('arquivo');
    expect(stripCopySuffix('arquivo_copy')).toBe('arquivo');
    expect(stripCopySuffix('arquivo copy 2')).toBe('arquivo');
    expect(stripCopySuffix('foto - Copy (3)')).toBe('foto');

    const names = [
      'arquivo.jpg',
      'arquivo (1).jpg',
      'arquivo - Cópia.jpeg',
      'arquivo_copy.JPG',
      'arquivo copy 2.jpeg'
    ];
    const keys = names.map((n) => buildNameKey(n, 'ignore-copy-suffix', false, true));
    expect(new Set(keys).size).toBe(1);

    expect(normalizeExtension('.JPEG', true)).toBe('.jpg');
    expect(normalizeExtension('.tiff', true)).toBe('.tif');
    expect(normalizeExtension('.HTML', true)).toBe('.htm');
    expect(normalizeExtension('.jpeg', false)).toBe('.jpeg');
  });

  it('lê EXIF de JPEG real (Make, Model, DateTimeOriginal, dimensões) e marca PNG como data de captura indisponível', async () => {
    const dir = createTempTree();
    const jpgPath = join(dir, 'IMG_0001.jpg');
    const pngPath = join(dir, 'IMG_0001.png');

    const jpgBuf = buildRealJpegFixture({
      make: 'Canon',
      model: 'EOS R6',
      dateTimeOriginal: '2025:06:15 14:30:00',
      width: 4000,
      height: 3000,
      payloadSeed: 'photo-bytes-A'
    });
    writeFileSync(jpgPath, jpgBuf);
    writeFileSync(pngPath, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));

    const parsedMem = parseJpegExifBuffer(jpgBuf);
    expect(parsedMem.cameraMake).toBe('Canon');
    expect(parsedMem.cameraModel).toBe('EOS R6');
    expect(parsedMem.imageWidth).toBe(4000);
    expect(parsedMem.imageHeight).toBe(3000);
    expect(parsedMem.captureDateUnavailable).toBe(false);
    expect(parsedMem.capturedAtMs).toBe(new Date(2025, 5, 15, 14, 30, 0).getTime());

    const jpgMeta = await readJpegExifMetadata(jpgPath);
    expect(jpgMeta.cameraModel).toBe('EOS R6');

    const pngMeta = await readJpegExifMetadata(pngPath);
    expect(pngMeta.capturedAtMs).toBeNull();
    expect(pngMeta.captureDateUnavailable).toBe(true);
  });

  it('cenário da câmera: agrupa fotos com mesmo nome e datas diferentes, e marca conteúdo idêntico, diferente e parcial', async () => {
    const dir = createTempTree();
    const cam1 = join(dir, 'CartaoA');
    const cam2 = join(dir, 'CartaoB');
    const cam3 = join(dir, 'CartaoC');
    mkdirSync(cam1);
    mkdirSync(cam2);
    mkdirSync(cam3);

    // 1. Mesmo nome, datas EXIF diferentes (relógio com defeito), MESMO conteúdo -> identical
    const sameBytes = buildRealJpegFixture({
      make: 'Sony',
      model: 'ILCE-7M4',
      dateTimeOriginal: '2025:01:10 10:00:00',
      width: 6000,
      height: 4000,
      payloadSeed: 'same-photo-payload'
    });
    writeFileSync(join(cam1, 'DSC0010.JPG'), sameBytes);
    writeFileSync(join(cam2, 'DSC0010.jpeg'), sameBytes);
    utimesSync(join(cam1, 'DSC0010.JPG'), new Date(2025, 0, 10), new Date(2025, 0, 10));
    utimesSync(join(cam2, 'DSC0010.jpeg'), new Date(2025, 4, 20), new Date(2025, 4, 20));

    // 2. Mesmo nome e MESMA data EXIF, mas fotos DIFERENTES -> different (autoSelectable = false!)
    const diffA = buildRealJpegFixture({
      make: 'Canon',
      model: 'EOS R6',
      dateTimeOriginal: '2025:03:05 18:15:00',
      width: 4000,
      height: 3000,
      payloadSeed: 'sunset-frame-A'
    });
    const diffB = buildRealJpegFixture({
      make: 'Canon',
      model: 'EOS R6',
      dateTimeOriginal: '2025:03:05 18:15:00',
      width: 4000,
      height: 3000,
      payloadSeed: 'mountain-frame-B-different'
    });
    writeFileSync(join(cam1, 'IMG_0042.jpg'), diffA);
    writeFileSync(join(cam2, 'IMG_0042.jpg'), diffB);

    // 3. Parcialmente idêntico (2 iguais + 1 diferente com mesmo nome) -> partial com 2 subgrupos
    writeFileSync(join(cam1, 'IMG_0099.jpg'), diffA);
    writeFileSync(join(cam2, 'IMG_0099.jpg'), diffA);
    writeFileSync(join(cam3, 'IMG_0099.jpg'), diffB);

    const svc = new DuplicatesService();
    const { progress, groups } = await svc.runScanAndWait({
      roots: [dir],
      excludedDirs: [],
      criteria: {
        ...BASE_CRITERIA,
        nameMode: 'ignore-copy-suffix',
        typeMode: 'same-extension',
        useExtensionEquivalences: true,
        dateSource: 'exif-captured',
        dateTolerance: 'ignore'
      },
      filters: {
        fileGroups: ['images'],
        includeHiddenOrSystem: false
      }
    });

    expect(progress.phase).toBe('completed');
    expect(groups).toHaveLength(3);

    const gIdentical = groups.find((g) => g.primaryName.toLowerCase().startsWith('dsc0010'));
    const gDifferent = groups.find((g) => g.primaryName.toLowerCase().startsWith('img_0042'));
    const gPartial = groups.find((g) => g.primaryName.toLowerCase().startsWith('img_0099'));

    expect(gIdentical?.contentMatch).toBe('identical');
    expect(gIdentical?.autoSelectable).toBe(true);
    expect(gIdentical?.files[0]?.cameraMake).toBe('Sony');

    expect(gDifferent?.contentMatch).toBe('different');
    expect(gDifferent?.autoSelectable).toBe(false);
    expect(gDifferent?.reclaimableBytes).toBe(0);
    expect(gDifferent?.files[0]?.cameraModel).toBe('EOS R6');

    expect(gPartial?.contentMatch).toBe('partial');
    expect(gPartial?.autoSelectable).toBe(false);
    expect(gPartial?.contentSubgroups).toHaveLength(2);

    // Testa paginação e filtro por contentFilter
    const pageDiff = svc.getPage({
      sessionId: progress.sessionId,
      page: 1,
      pageSize: 10,
      contentFilter: 'different'
    });
    expect(pageDiff.totalFilteredGroups).toBe(1);
    expect(pageDiff.groups[0]?.id).toBe(gDifferent?.id);
  });

  it('cobre tolerâncias de data (within-hours e within-days), hard links e pastas excluídas', async () => {
    const dir = createTempTree();
    const active = join(dir, 'Ativos');
    const excluded = join(dir, 'Ignorada');
    mkdirSync(active);
    mkdirSync(excluded);

    const f1 = join(active, 'relatorio.txt');
    const f2 = join(active, 'relatorio (1).txt');
    const f3 = join(active, 'relatorio_copy.txt');
    const fHardLink = join(active, 'relatorio_hardlink.txt');
    const fExcluded = join(excluded, 'relatorio.txt');

    writeFileSync(f1, 'conteudo-relatorio-v1');
    writeFileSync(f2, 'conteudo-relatorio-v1');
    writeFileSync(f3, 'conteudo-relatorio-v1');
    writeFileSync(fExcluded, 'conteudo-relatorio-v1');

    let usedRealHardLink = false;
    try {
      linkSync(f1, fHardLink);
      usedRealHardLink = true;
    } catch {
      // Em ambientes Windows sandboxed, linkSync pode retornar EPERM; criamos arquivo e simulamos mesmo (dev, ino)
      writeFileSync(fHardLink, 'conteudo-relatorio-v1');
    }

    // f1: 10:00, f2: 11:30 (dentro de 2h), f3: 3 dias depois
    const t1 = new Date(2025, 5, 1, 10, 0, 0);
    const t2 = new Date(2025, 5, 1, 11, 30, 0);
    const t3 = new Date(2025, 5, 4, 10, 0, 0);
    utimesSync(f1, t1, t1);
    utimesSync(f2, t2, t2);
    utimesSync(f3, t3, t3);
    utimesSync(fHardLink, t1, t1);
    utimesSync(fExcluded, t1, t1);

    const f1Stat = await lstat(f1, { bigint: true });
    const svc = new DuplicatesService(
      undefined,
      undefined,
      usedRealHardLink
        ? undefined
        : async (p, opts) => {
            const st = await lstat(p, opts);
            if (p.toLowerCase() === fHardLink.toLowerCase()) {
              return Object.assign(Object.create(Object.getPrototypeOf(st)), st, {
                dev: f1Stat.dev,
                ino: f1Stat.ino || 999999n
              });
            }
            if (p.toLowerCase() === f1.toLowerCase() && st.ino === 0n) {
              return Object.assign(Object.create(Object.getPrototypeOf(st)), st, { ino: 999999n });
            }
            return st;
          }
    );

    // 1. Tolerância de até 2 horas: agrupa f1 e f2; ignora f3 (3 dias), fExcluded (excluída) e fHardLink (hard link)
    const rHours = await svc.runScanAndWait({
      roots: [dir],
      excludedDirs: [excluded],
      criteria: {
        ...BASE_CRITERIA,
        nameMode: 'ignore-copy-suffix',
        dateSource: 'modified',
        dateTolerance: 'within-hours',
        dateToleranceValue: 2,
        sameContent: true
      },
      filters: { includeHiddenOrSystem: false }
    });

    expect(rHours.progress.skippedHardLinks).toBeGreaterThanOrEqual(1);
    expect(rHours.groups).toHaveLength(1);
    expect(rHours.groups[0]?.fileCount).toBe(2);

    // 2. Tolerância de até 5 dias: agrupa f1, f2 e f3
    const rDays = await svc.runScanAndWait({
      roots: [dir],
      excludedDirs: [excluded],
      criteria: {
        ...BASE_CRITERIA,
        nameMode: 'ignore-copy-suffix',
        dateSource: 'modified',
        dateTolerance: 'within-days',
        dateToleranceValue: 5,
        sameContent: true
      },
      filters: { includeHiddenOrSystem: false }
    });
    expect(rDays.groups).toHaveLength(1);
    expect(rDays.groups[0]?.fileCount).toBe(3);
  });

  it('valida pastas de origem no processo principal e suporta cancelamento', async () => {
    expect(() => validateDuplicateRoots(['\\\\servidor\\compartilhado'])).toThrow(/rede/i);
    expect(() => validateDuplicateRoots(['C:\\'], false)).toThrow(/SYSTEM_ROOT_CONFIRMATION_REQUIRED/);

    const dir = createTempTree();
    for (let i = 0; i < 40; i += 1) {
      writeFileSync(join(dir, `item-${i}.bin`), Buffer.alloc(1024, i % 5));
    }

    const svc = new DuplicatesService();
    const started = svc.startScan({
      roots: [dir],
      excludedDirs: [],
      criteria: { ...BASE_CRITERIA, sameContent: true },
      filters: { includeHiddenOrSystem: false }
    });
    expect(svc.cancelScan(started.sessionId)).toBe(true);

    // Aguarda encerrar
    await new Promise((r) => setTimeout(r, 120));
    const st = svc.getStatus(started.sessionId);
    expect(st && ['cancelled', 'completed'].includes(st.phase)).toBe(true);
  });
});
