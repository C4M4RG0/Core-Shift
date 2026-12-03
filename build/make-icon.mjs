import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { deflateSync } from 'node:zlib';

/**
 * Gera os ícones oficiais do CoreShift (build/icon.ico, build/icon.png e assets/tray/icon.png)
 * sem dependências externas, desenhando um emblema geométrico anti-aliased em RGBA.
 */

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const t = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
  return Buffer.concat([len, t, data, crc]);
}

function encodePng(width, height, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }

  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0))
  ]);
}

function renderIcon(size) {
  const buf = Buffer.alloc(size * size * 4);
  const half = size / 2;
  const rCorner = size * 0.22;
  const pad = size * 0.06;
  const boxHalf = half - pad - rCorner;

  const blend = (idx, r, g, b, a) => {
    const srcA = Math.min(1, Math.max(0, a));
    const dstA = buf[idx + 3] / 255;
    const outA = srcA + dstA * (1 - srcA);
    if (outA <= 0) return;
    buf[idx] = Math.round((r * srcA + buf[idx] * dstA * (1 - srcA)) / outA);
    buf[idx + 1] = Math.round((g * srcA + buf[idx + 1] * dstA * (1 - srcA)) / outA);
    buf[idx + 2] = Math.round((b * srcA + buf[idx + 2] * dstA * (1 - srcA)) / outA);
    buf[idx + 3] = Math.round(outA * 255);
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const dx = x + 0.5 - half;
      const dy = y + 0.5 - half;

      // SDF do quadrado arredondado de fundo
      const qx = Math.max(Math.abs(dx) - boxHalf, 0);
      const qy = Math.max(Math.abs(dy) - boxHalf, 0);
      const dBox = Math.hypot(qx, qy) - rCorner;

      if (dBox < 1) {
        const alpha = Math.min(1, Math.max(0, 0.5 - dBox));
        // Gradiente escuro grafite
        const t = (y / size) * 0.65 + (x / size) * 0.35;
        blend(idx, 12 + t * 14, 16 + t * 18, 26 + t * 22, alpha);
      }

      // Borda sutil externa
      const borderDist = Math.abs(dBox + size * 0.015);
      if (borderDist < size * 0.02 && dBox < 0.5) {
        blend(idx, 45, 212, 191, 0.35 * (1 - borderDist / (size * 0.02)));
      }

      // Arco externo em "C" (CoreShift)
      const dist = Math.hypot(dx, dy);
      const angle = Math.atan2(dy, dx); // -PI..PI
      const outerR = size * 0.29;
      const ringW = size * 0.068;
      const inGap = Math.abs(angle) < 0.58; // abertura à direita
      const dRing = Math.abs(dist - outerR) - ringW / 2;
      if (!inGap && dRing < 1) {
        const a = Math.min(1, Math.max(0, 0.5 - dRing));
        blend(idx, 45, 212, 191, a);
      }

      // Núcleo interno deslocado (Shift)
      const coreDist = Math.hypot(dx - size * 0.055, dy);
      const coreR = size * 0.105;
      if (coreDist - coreR < 1) {
        const a = Math.min(1, Math.max(0, 0.5 - (coreDist - coreR)));
        blend(idx, 79, 140, 255, a);
      }
    }
  }
  return encodePng(size, size, buf);
}

function encodeIco(pngBuffers) {
  const count = pngBuffers.length;
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2); // ICO
  header.writeUInt16LE(count, 4);

  const entries = [];
  let offset = 6 + count * 16;

  for (const { size, png } of pngBuffers) {
    const entry = Buffer.alloc(16);
    entry[0] = size >= 256 ? 0 : size;
    entry[1] = size >= 256 ? 0 : size;
    entry[2] = 0;
    entry[3] = 0;
    entry.writeUInt16LE(1, 4);
    entry.writeUInt16LE(32, 6);
    entry.writeUInt32LE(png.length, 8);
    entry.writeUInt32LE(offset, 12);
    entries.push(entry);
    offset += png.length;
  }

  return Buffer.concat([header, ...entries, ...pngBuffers.map((p) => p.png)]);
}

const sizes = [16, 32, 48, 64, 128, 256];
const rendered = sizes.map((size) => ({ size, png: renderIcon(size) }));
const ico = encodeIco(rendered);

const outputs = [
  { path: resolve('build/icon.ico'), data: ico },
  { path: resolve('build/icon.png'), data: rendered.find((r) => r.size === 256).png },
  { path: resolve('assets/tray/icon.png'), data: rendered.find((r) => r.size === 64).png }
];

for (const out of outputs) {
  mkdirSync(dirname(out.path), { recursive: true });
  writeFileSync(out.path, out.data);
  console.log(`Gerado: ${out.path} (${out.data.length} bytes)`);
}
