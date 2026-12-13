import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

export interface SafeZipLimits {
  maxEntries?: number;
  maxTotalBytes?: number;
  maxEntryBytes?: number;
  maxPathLength?: number;
}

const DEFAULT_MAX_ENTRIES = 2000;
const DEFAULT_MAX_TOTAL_BYTES = 512 * 1024 * 1024; // 512 MB
const DEFAULT_MAX_ENTRY_BYTES = 256 * 1024 * 1024; // 256 MB
const DEFAULT_MAX_PATH_LENGTH = 200;

export interface ExtractedZipResult {
  extractDir: string;
  files: string[];
  totalExtractedBytes: number;
}

export interface ResolvedInfPackage {
  infPath: string;
  catPath: string;
  catalogFileName: string;
  /** Valor resolvido da diretiva `Provider` na seção `[Version]` do INF (incluindo `[Strings]`). */
  provider: string | null;
  extractedFiles: string[];
}

/**
 * Extrai um arquivo .zip em `extractDir` com limites estritos de quantidade de arquivos,
 * tamanho total (proteção contra zip bomb) e caminho (proteção contra Zip-Slip e caminhos longos).
 * Suporta métodos STORE (0) e DEFLATE (8) sem invocar shell ou ferramentas externas.
 */
export async function extractZipSafely(
  zipPath: string,
  extractDir: string,
  limits?: SafeZipLimits
): Promise<ExtractedZipResult> {
  const maxEntries = limits?.maxEntries ?? DEFAULT_MAX_ENTRIES;
  const maxTotalBytes = limits?.maxTotalBytes ?? DEFAULT_MAX_TOTAL_BYTES;
  const maxEntryBytes = limits?.maxEntryBytes ?? DEFAULT_MAX_ENTRY_BYTES;
  const maxPathLength = limits?.maxPathLength ?? DEFAULT_MAX_PATH_LENGTH;

  const buf = await fs.promises.readFile(zipPath);
  const eocdOffset = findEndOfCentralDirectory(buf);
  if (eocdOffset < 0) {
    throw new Error('INVALID_ZIP: O arquivo baixado não é um pacote .zip válido.');
  }

  const totalEntries = buf.readUInt16LE(eocdOffset + 10);
  const cdSize = buf.readUInt32LE(eocdOffset + 12);
  const cdOffset = buf.readUInt32LE(eocdOffset + 16);

  if (totalEntries === 0) {
    throw new Error('EMPTY_ZIP: O pacote .zip não contém arquivos.');
  }
  if (totalEntries > maxEntries) {
    throw new Error(`ZIP_LIMIT_EXCEEDED: Pacote excede o limite máximo de ${maxEntries} entradas.`);
  }
  if (cdOffset + cdSize > buf.length) {
    throw new Error('INVALID_ZIP: Diretório central do arquivo .zip está corrompido ou truncado.');
  }

  const resolvedRoot = path.resolve(extractDir);
  await fs.promises.mkdir(resolvedRoot, { recursive: true });

  const extractedFiles: string[] = [];
  let totalExtractedBytes = 0;
  let cursor = cdOffset;

  for (let i = 0; i < totalEntries; i += 1) {
    if (cursor + 46 > buf.length || buf.readUInt32LE(cursor) !== 0x02014b50) {
      throw new Error('INVALID_ZIP: Assinatura inválida no diretório central do .zip.');
    }

    const compressionMethod = buf.readUInt16LE(cursor + 10);
    const compressedSize = buf.readUInt32LE(cursor + 20);
    const uncompressedSize = buf.readUInt32LE(cursor + 24);
    const nameLen = buf.readUInt16LE(cursor + 28);
    const extraLen = buf.readUInt16LE(cursor + 30);
    const commentLen = buf.readUInt16LE(cursor + 32);
    const externalAttrs = buf.readUInt32LE(cursor + 38);
    const localHeaderOffset = buf.readUInt32LE(cursor + 42);

    const rawName = buf.subarray(cursor + 46, cursor + 46 + nameLen).toString('utf8');
    cursor += 46 + nameLen + extraLen + commentLen;

    // Rejeita symlinks UNIX embutidos em ZIP (S_IFLNK = 0o120000)
    const unixMode = (externalAttrs >>> 16) & 0o170000;
    if (unixMode === 0o120000) {
      throw new Error(`ZIP_UNSAFE_ENTRY: Link simbólico não permitido no pacote (${rawName}).`);
    }

    // Valida caminho relativo contra Zip-Slip, NUL bytes e limites de comprimento
    if (!rawName || rawName.includes('\0') || rawName.length > maxPathLength) {
      throw new Error(`ZIP_UNSAFE_PATH: Caminho inválido ou longo demais no pacote (${rawName.slice(0, 60)}).`);
    }
    const normalizedRel = rawName.replace(/\\/g, '/');
    if (
      normalizedRel.startsWith('/') ||
      /^[A-Za-z]:/.test(normalizedRel) ||
      normalizedRel.split('/').some((seg) => seg === '..')
    ) {
      throw new Error(`ZIP_PATH_TRAVERSAL: Tentativa de escape de diretório bloqueada (${rawName}).`);
    }

    const destPath = path.resolve(resolvedRoot, normalizedRel);
    const relCheck = path.relative(resolvedRoot, destPath);
    if (relCheck.startsWith('..') || path.isAbsolute(relCheck)) {
      throw new Error(`ZIP_PATH_TRAVERSAL: Caminho fora do diretório temporário (${rawName}).`);
    }

    if (normalizedRel.endsWith('/')) {
      await fs.promises.mkdir(destPath, { recursive: true });
      continue;
    }

    if (uncompressedSize > maxEntryBytes) {
      throw new Error(`ZIP_LIMIT_EXCEEDED: Entrada "${rawName}" excede o limite de tamanho permitido.`);
    }
    if (totalExtractedBytes + uncompressedSize > maxTotalBytes) {
      throw new Error('ZIP_LIMIT_EXCEEDED: Tamanho total extraído excede o limite de segurança.');
    }

    if (
      localHeaderOffset + 30 > buf.length ||
      buf.readUInt32LE(localHeaderOffset) !== 0x04034b50
    ) {
      throw new Error(`INVALID_ZIP: Cabeçalho local corrompido para "${rawName}".`);
    }

    const localNameLen = buf.readUInt16LE(localHeaderOffset + 26);
    const localExtraLen = buf.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > buf.length) {
      throw new Error(`INVALID_ZIP: Dados truncados para "${rawName}".`);
    }

    const compressedData = buf.subarray(dataStart, dataEnd);
    let fileContent: Buffer;
    if (compressionMethod === 0) {
      fileContent = compressedData;
    } else if (compressionMethod === 8) {
      fileContent = zlib.inflateRawSync(compressedData, {
        maxOutputLength: Math.min(maxEntryBytes, maxTotalBytes - totalExtractedBytes)
      });
    } else {
      throw new Error(`UNSUPPORTED_ZIP_METHOD: Método de compressão ${compressionMethod} não suportado.`);
    }

    totalExtractedBytes += fileContent.length;
    if (totalExtractedBytes > maxTotalBytes) {
      throw new Error('ZIP_LIMIT_EXCEEDED: Tamanho real extraído excede o limite de segurança.');
    }

    await fs.promises.mkdir(path.dirname(destPath), { recursive: true });
    await fs.promises.writeFile(destPath, fileContent);
    extractedFiles.push(destPath);
  }

  return {
    extractDir: resolvedRoot,
    files: extractedFiles,
    totalExtractedBytes
  };
}

function findEndOfCentralDirectory(buf: Buffer): number {
  const minOffset = Math.max(0, buf.length - 65557);
  for (let i = buf.length - 22; i >= minOffset; i -= 1) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      return i;
    }
  }
  return -1;
}

function decodeInfText(rawContent: Buffer | string): string {
  if (typeof rawContent === 'string') return rawContent;
  if (rawContent.length >= 2 && rawContent[0] === 0xff && rawContent[1] === 0xfe) {
    return rawContent.subarray(2).toString('utf16le');
  }
  if (rawContent.length >= 3 && rawContent[0] === 0xef && rawContent[1] === 0xbb && rawContent[2] === 0xbf) {
    return rawContent.subarray(3).toString('utf8');
  }
  return rawContent.toString('utf8');
}

/**
 * Extrai a diretiva `Provider` da seção `[Version]` de um arquivo `.inf`,
 * resolvendo tokens `%Chave%` declarados na seção `[Strings]`.
 */
export function parseInfProvider(rawContent: Buffer | string): string | null {
  const text = decodeInfText(rawContent);
  const lines = text.split(/\r?\n/);
  let currentSection = '';
  let rawProvider: string | null = null;
  const stringsMap = new Map<string, string>();

  for (const rawLine of lines) {
    const line = stripInfComment(rawLine).trim();
    if (!line) continue;

    const sectionMatch = /^\[([^\]]+)\]$/.exec(line);
    if (sectionMatch) {
      currentSection = sectionMatch[1]!.trim().toLowerCase();
      continue;
    }

    const eqIdx = line.indexOf('=');
    if (eqIdx < 1) continue;
    const key = line.slice(0, eqIdx).trim().toLowerCase();
    let val = line.slice(eqIdx + 1).trim();
    if (val.startsWith('"') && val.endsWith('"') && val.length >= 2) {
      val = val.slice(1, -1).trim();
    }

    if (currentSection === 'version' && key === 'provider' && val.length > 0 && rawProvider === null) {
      rawProvider = val;
    } else if (currentSection === 'strings' && val.length > 0) {
      stringsMap.set(key, val);
    }
  }

  if (!rawProvider) return null;
  const tokenMatch = /^%([^%]+)%$/.exec(rawProvider);
  if (tokenMatch) {
    const resolved = stringsMap.get(tokenMatch[1]!.trim().toLowerCase());
    return resolved && resolved.trim().length > 0 ? resolved.trim() : null;
  }
  return rawProvider;
}

/**
 * Lê um arquivo .inf (UTF-8 ou UTF-16LE com/sem BOM) e extrai o nome do catálogo
 * declarado pela diretiva `CatalogFile` / `CatalogFile.NTamd64` / `CatalogFile.NT` na seção `[Version]`.
 */
export function parseInfCatalogFileDirective(
  rawContent: Buffer | string,
  arch: 'x64' | 'arm64' = 'x64'
): string | null {
  const text = decodeInfText(rawContent);

  const lines = text.split(/\r?\n/);
  let inVersionSection = false;
  const found = new Map<string, string>();

  for (const rawLine of lines) {
    // Remove comentários iniciados por ';' fora de aspas
    const line = stripInfComment(rawLine).trim();
    if (!line) continue;

    const sectionMatch = /^\[([^\]]+)\]$/.exec(line);
    if (sectionMatch) {
      inVersionSection = sectionMatch[1]!.trim().toLowerCase() === 'version';
      continue;
    }

    if (!inVersionSection) continue;

    const kvMatch = /^(catalogfile(?:\.[a-z0-9_]+)?)\s*=\s*(.+)$/i.exec(line);
    if (!kvMatch) continue;

    const key = kvMatch[1]!.trim().toLowerCase();
    let val = kvMatch[2]!.trim();
    if (val.startsWith('"') && val.endsWith('"') && val.length >= 2) {
      val = val.slice(1, -1).trim();
    }
    if (val.length > 0) {
      found.set(key, val);
    }
  }

  const preferredKeys =
    arch === 'arm64'
      ? ['catalogfile.ntarm64', 'catalogfile.nt', 'catalogfile']
      : ['catalogfile.ntamd64', 'catalogfile.nt', 'catalogfile'];

  for (const key of preferredKeys) {
    const val = found.get(key);
    if (val) return val;
  }

  // Fallback para qualquer chave catalogfile.* válida
  for (const val of found.values()) {
    if (val) return val;
  }
  return null;
}

function stripInfComment(line: string): string {
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') inQuotes = !inQuotes;
    else if (ch === ';' && !inQuotes) return line.slice(0, i);
  }
  return line;
}

/**
 * Localiza o arquivo `.inf` principal dentro do pacote extraído e resolve o `.cat`
 * indicado pela diretiva `CatalogFile`, garantindo contenção dentro de `extractDir`.
 */
export async function resolveExtractedInfAndCatalog(
  extractDir: string,
  extractedFiles: readonly string[],
  arch: 'x64' | 'arm64' = 'x64'
): Promise<ResolvedInfPackage> {
  const resolvedRoot = path.resolve(extractDir);
  const infFiles = extractedFiles
    .filter((f) => f.toLowerCase().endsWith('.inf'))
    .sort((a, b) => a.length - b.length || a.localeCompare(b));

  if (infFiles.length === 0) {
    throw new Error('INF_NOT_FOUND: Nenhum arquivo .inf encontrado dentro do pacote de driver.');
  }

  // Tenta encontrar o primeiro INF válido que declare CatalogFile
  let missingCatalogErr: Error | null = null;
  let noDirectiveSeen = false;

  for (const infPath of infFiles) {
    const raw = await fs.promises.readFile(infPath);
    const catalogFileName = parseInfCatalogFileDirective(raw, arch);
    if (!catalogFileName) {
      noDirectiveSeen = true;
      continue;
    }

    if (
      catalogFileName.includes('\0') ||
      catalogFileName.includes('..') ||
      path.isAbsolute(catalogFileName) ||
      /^[A-Za-z]:/.test(catalogFileName)
    ) {
      throw new Error(`CATALOG_UNSAFE_PATH: Diretiva CatalogFile insegura no INF (${catalogFileName}).`);
    }

    const candidateCat = path.resolve(path.dirname(infPath), catalogFileName);
    const rel = path.relative(resolvedRoot, candidateCat);
    if (rel.startsWith('..') || path.isAbsolute(rel)) {
      throw new Error(`CATALOG_UNSAFE_PATH: Catálogo fora do diretório extraído (${catalogFileName}).`);
    }

    if (fs.existsSync(candidateCat) && fs.statSync(candidateCat).isFile()) {
      return {
        infPath,
        catPath: candidateCat,
        catalogFileName,
        provider: parseInfProvider(raw),
        extractedFiles: [...extractedFiles]
      };
    }

    missingCatalogErr = new Error(
      `CATALOG_FILE_MISSING: Catálogo "${catalogFileName}" indicado pelo INF não foi encontrado no pacote.`
    );
  }

  if (missingCatalogErr) {
    throw missingCatalogErr;
  }
  if (noDirectiveSeen) {
    throw new Error('INF_MISSING_CATALOG_DIRECTIVE: O arquivo .inf não declara diretiva CatalogFile na seção [Version].');
  }
  throw new Error('INF_NOT_FOUND: Nenhum pacote INF válido encontrado.');
}

/**
 * Utilitário determinístico para criar buffers .zip válidos (STORE) em testes automatizados.
 */
export function buildZipBuffer(entries: Record<string, string | Buffer>): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const [rawName, rawData] of Object.entries(entries)) {
    const nameBuf = Buffer.from(rawName, 'utf8');
    const dataBuf = typeof rawData === 'string' ? Buffer.from(rawData, 'utf8') : rawData;
    const crc = crc32(dataBuf);

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4); // version needed
    localHeader.writeUInt16LE(0, 6); // flags
    localHeader.writeUInt16LE(0, 8); // STORE
    localHeader.writeUInt16LE(0, 10);
    localHeader.writeUInt16LE(0, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(dataBuf.length, 18);
    localHeader.writeUInt32LE(dataBuf.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    localParts.push(localHeader, nameBuf, dataBuf);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0, 8);
    centralHeader.writeUInt16LE(0, 10); // STORE
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(dataBuf.length, 20);
    centralHeader.writeUInt32LE(dataBuf.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + dataBuf.length;
  }

  const cdBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(Object.keys(entries).length, 8);
  eocd.writeUInt16LE(Object.keys(entries).length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, cdBuf, eocd]);
}

function crc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    crc ^= buf[i]!;
    for (let j = 0; j < 8; j += 1) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}
