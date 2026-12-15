import { open } from 'node:fs/promises';
import { extname } from 'node:path';

/**
 * Limite máximo lido do início de um JPEG para extrair EXIF APP1 + dimensões SOF
 * sem jamais carregar o arquivo inteiro na memória.
 */
const MAX_EXIF_HEADER_BYTES = 131_072; // 128 KB

export interface ExifMetadata {
  capturedAtMs: number | null;
  captureDateUnavailable: boolean;
  cameraMake: string | null;
  cameraModel: string | null;
  imageWidth: number | null;
  imageHeight: number | null;
}

const EMPTY_METADATA: ExifMetadata = {
  capturedAtMs: null,
  captureDateUnavailable: true,
  cameraMake: null,
  cameraModel: null,
  imageWidth: null,
  imageHeight: null
};

function readU16(buf: Buffer, offset: number, littleEndian: boolean): number {
  return littleEndian ? buf.readUInt16LE(offset) : buf.readUInt16BE(offset);
}

function readU32(buf: Buffer, offset: number, littleEndian: boolean): number {
  return littleEndian ? buf.readUInt32LE(offset) : buf.readUInt32BE(offset);
}

function readAsciiTag(
  buf: Buffer,
  tiffStart: number,
  entryOffset: number,
  count: number,
  littleEndian: boolean
): string | null {
  if (count <= 0 || count > 256) return null;
  let dataStart: number;
  if (count <= 4) {
    dataStart = entryOffset + 8;
  } else {
    const relOffset = readU32(buf, entryOffset + 8, littleEndian);
    dataStart = tiffStart + relOffset;
  }
  if (dataStart < 0 || dataStart + count > buf.length) return null;
  const raw = buf.subarray(dataStart, dataStart + count).toString('ascii');
  const cleaned = raw.replace(/\0+$/, '').trim();
  return cleaned.length > 0 ? cleaned : null;
}

function readNumericTag(
  buf: Buffer,
  entryOffset: number,
  type: number,
  littleEndian: boolean
): number | null {
  // 3 = SHORT (16-bit), 4 = LONG (32-bit)
  if (type === 3) {
    return readU16(buf, entryOffset + 8, littleEndian);
  }
  if (type === 4) {
    return readU32(buf, entryOffset + 8, littleEndian);
  }
  return null;
}

/**
 * Converte data EXIF no padrão `"YYYY:MM:DD HH:MM:SS"` para timestamp em ms.
 */
export function parseExifDateString(raw: string): number | null {
  const m = raw.trim().match(/^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2}):(\d{2})$/);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const hour = Number(m[4]);
  const minute = Number(m[5]);
  const second = Number(m[6]);
  if (year < 1970 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  if (hour > 23 || minute > 59 || second > 59) return null;
  const ts = new Date(year, month - 1, day, hour, minute, second).getTime();
  return Number.isFinite(ts) ? ts : null;
}

/**
 * Faz o parse de um buffer contendo o início de um arquivo JPEG.
 * Lê apenas segmento APP1 (`Exif\0\0`) com as tags `DateTimeOriginal`, `Make`, `Model`,
 * `ImageWidth`/`PixelXDimension` e `ImageHeight`/`PixelYDimension`, com fallback SOF0/SOF2.
 */
export function parseJpegExifBuffer(buf: Buffer): ExifMetadata {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) {
    return { ...EMPTY_METADATA };
  }

  let capturedAtMs: number | null = null;
  let cameraMake: string | null = null;
  let cameraModel: string | null = null;
  let imageWidth: number | null = null;
  let imageHeight: number | null = null;

  let offset = 2;
  while (offset + 4 <= buf.length) {
    if (buf[offset] !== 0xff) break;
    while (offset < buf.length && buf[offset] === 0xff) offset += 1;
    if (offset >= buf.length) break;

    const marker = buf[offset]!;
    offset += 1;

    // SOS (Start of Scan) ou EOI -> fim dos cabeçalhos
    if (marker === 0xda || marker === 0xd9) break;
    // Marcadores sem comprimento (RSTn, TEM)
    if ((marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) continue;

    if (offset + 2 > buf.length) break;
    const segLen = buf.readUInt16BE(offset);
    if (segLen < 2) break;
    const segStart = offset + 2;
    const segEnd = Math.min(buf.length, offset + segLen);

    // APP1 (EXIF)
    if (marker === 0xe1 && segStart + 14 <= segEnd) {
      if (buf.subarray(segStart, segStart + 6).toString('ascii') === 'Exif\0\0') {
        const tiffStart = segStart + 6;
        const endianTag = buf.subarray(tiffStart, tiffStart + 2).toString('ascii');
        const littleEndian = endianTag === 'II';
        if (littleEndian || endianTag === 'MM') {
          const magic = readU16(buf, tiffStart + 2, littleEndian);
          if (magic === 42) {
            const ifd0Rel = readU32(buf, tiffStart + 4, littleEndian);
            const ifd0Start = tiffStart + ifd0Rel;
            let exifIfdOffset: number | null = null;

            if (ifd0Start >= tiffStart && ifd0Start + 2 <= segEnd) {
              const entryCount = readU16(buf, ifd0Start, littleEndian);
              for (let i = 0; i < entryCount; i += 1) {
                const entryOff = ifd0Start + 2 + i * 12;
                if (entryOff + 12 > segEnd) break;
                const tag = readU16(buf, entryOff, littleEndian);
                const type = readU16(buf, entryOff + 2, littleEndian);
                const count = readU32(buf, entryOff + 4, littleEndian);

                if (tag === 0x010f && type === 2) {
                  cameraMake = readAsciiTag(buf, tiffStart, entryOff, count, littleEndian);
                } else if (tag === 0x0110 && type === 2) {
                  cameraModel = readAsciiTag(buf, tiffStart, entryOff, count, littleEndian);
                } else if (tag === 0x0100 && imageWidth === null) {
                  imageWidth = readNumericTag(buf, entryOff, type, littleEndian);
                } else if (tag === 0x0101 && imageHeight === null) {
                  imageHeight = readNumericTag(buf, entryOff, type, littleEndian);
                } else if (tag === 0x8769) {
                  const ptr = readNumericTag(buf, entryOff, type, littleEndian);
                  if (ptr !== null) exifIfdOffset = tiffStart + ptr;
                }
              }
            }

            if (exifIfdOffset !== null && exifIfdOffset >= tiffStart && exifIfdOffset + 2 <= segEnd) {
              const exifCount = readU16(buf, exifIfdOffset, littleEndian);
              for (let i = 0; i < exifCount; i += 1) {
                const entryOff = exifIfdOffset + 2 + i * 12;
                if (entryOff + 12 > segEnd) break;
                const tag = readU16(buf, entryOff, littleEndian);
                const type = readU16(buf, entryOff + 2, littleEndian);
                const count = readU32(buf, entryOff + 4, littleEndian);

                if (tag === 0x9003 && type === 2) {
                  const dateStr = readAsciiTag(buf, tiffStart, entryOff, count, littleEndian);
                  if (dateStr) capturedAtMs = parseExifDateString(dateStr);
                } else if (tag === 0xa002) {
                  const w = readNumericTag(buf, entryOff, type, littleEndian);
                  if (w && w > 0) imageWidth = w;
                } else if (tag === 0xa003) {
                  const h = readNumericTag(buf, entryOff, type, littleEndian);
                  if (h && h > 0) imageHeight = h;
                }
              }
            }
          }
        }
      }
    }

    // SOF0 / SOF1 / SOF2: fallback para dimensões reais da imagem JPEG
    if ((marker === 0xc0 || marker === 0xc1 || marker === 0xc2) && segStart + 5 <= segEnd) {
      if (imageHeight === null) imageHeight = buf.readUInt16BE(segStart + 1);
      if (imageWidth === null) imageWidth = buf.readUInt16BE(segStart + 3);
    }

    offset += segLen;
  }

  return {
    capturedAtMs,
    captureDateUnavailable: capturedAtMs === null,
    cameraMake,
    cameraModel,
    imageWidth,
    imageHeight
  };
}

export async function readJpegExifMetadata(filePath: string): Promise<ExifMetadata> {
  const ext = extname(filePath).toLowerCase();
  if (ext !== '.jpg' && ext !== '.jpeg') {
    return { ...EMPTY_METADATA };
  }

  const fh = await open(filePath, 'r');
  try {
    const buf = Buffer.allocUnsafe(MAX_EXIF_HEADER_BYTES);
    const { bytesRead } = await fh.read(buf, 0, MAX_EXIF_HEADER_BYTES, 0);
    if (bytesRead < 4) return { ...EMPTY_METADATA };
    return parseJpegExifBuffer(buf.subarray(0, bytesRead));
  } catch {
    return { ...EMPTY_METADATA };
  } finally {
    await fh.close();
  }
}
