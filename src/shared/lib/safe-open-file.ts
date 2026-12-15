/**
 * Lista fechada (allowlist) de extensões seguras para abrir no aplicativo padrão
 * via shell.openPath a partir da tela de Arquivos duplicados.
 *
 * Qualquer arquivo fora desta lista — incluindo executáveis, instaladores,
 * scripts, atalhos, bibliotecas e arquivos de registro/painel de controle —
 * é bloqueado no processo principal para evitar execução acidental com os
 * privilégios do CoreShift.
 */

export const SAFE_OPEN_EXTENSIONS = new Set<string>([
  // Imagens (raster — exclui .svg por poder conter script em navegador)
  '.jpg',
  '.jpeg',
  '.png',
  '.gif',
  '.bmp',
  '.webp',
  '.avif',
  '.heic',
  '.heif',
  '.tif',
  '.tiff',
  '.ico',
  '.raw',
  '.cr2',
  '.nef',
  '.arw',
  '.dng',
  '.psd',
  // Vídeos
  '.mp4',
  '.mkv',
  '.avi',
  '.mov',
  '.wmv',
  '.webm',
  '.m4v',
  '.mpg',
  '.mpeg',
  '.flv',
  '.3gp',
  // Áudio
  '.mp3',
  '.wav',
  '.flac',
  '.aac',
  '.ogg',
  '.opus',
  '.m4a',
  '.wma',
  '.aiff',
  '.mid',
  '.midi',
  // Documentos (exclui formatos Office com macros como .docm/.xlsm/.pptm)
  '.pdf',
  '.doc',
  '.docx',
  '.xls',
  '.xlsx',
  '.ppt',
  '.pptx',
  '.odt',
  '.ods',
  '.odp',
  '.rtf',
  '.epub',
  '.csv',
  // Textos e legendas
  '.txt',
  '.md',
  '.log',
  '.json',
  '.xml',
  '.yaml',
  '.yml',
  '.ini',
  '.cfg',
  '.conf',
  '.srt',
  '.vtt',
  '.ass',
  // Compactados
  '.zip',
  '.rar',
  '.7z',
  '.tar',
  '.gz',
  '.bz2',
  '.xz',
  '.tgz'
]);

/**
 * Exemplos explícitos de extensões perigosas/executáveis cobertas pelo bloqueio.
 * A validação usa a allowlist SAFE_OPEN_EXTENSIONS acima (defesa mais restritiva),
 * garantindo que todas estas e quaisquer outras extensões executáveis sejam recusadas.
 */
export const DANGEROUS_EXECUTABLE_EXTENSIONS: readonly string[] = [
  '.exe',
  '.msi',
  '.bat',
  '.cmd',
  '.ps1',
  '.psm1',
  '.vbs',
  '.vbe',
  '.js',
  '.jse',
  '.lnk',
  '.url',
  '.scr',
  '.com',
  '.pif',
  '.reg',
  '.cpl',
  '.msc',
  '.dll',
  '.sys',
  '.jar',
  '.hta',
  '.wsf',
  '.wsh',
  '.appx',
  '.msix',
  '.msixbundle',
  '.msp',
  '.inf',
  '.ps2',
  '.docm',
  '.xlsm',
  '.pptm'
];

export const EXECUTABLE_OPEN_BLOCKED_NOTE =
  'Arquivos executáveis não são abertos pelo CoreShift';

/**
 * Extrai a extensão final normalizada (minúscula, com ponto) de um caminho ou nome de arquivo.
 * Rejeita NTFS Alternate Data Streams (dois-pontos fora da letra de unidade) e
 * remove pontos/espaços finais que o Windows ignora na resolução de nomes.
 */
export function extractNormalizedExtension(filePath: string): string | null {
  if (!filePath || typeof filePath !== 'string') return null;

  // Rejeita Alternate Data Streams do NTFS (ex.: C:\foto.jpg:evil.exe)
  const afterDrive = /^[a-zA-Z]:/.test(filePath) ? filePath.slice(2) : filePath;
  if (afterDrive.includes(':')) return null;

  const lastSep = Math.max(filePath.lastIndexOf('\\'), filePath.lastIndexOf('/'));
  const rawBase = lastSep >= 0 ? filePath.slice(lastSep + 1) : filePath;
  // Windows ignora espaços e pontos finais no nome de arquivo
  const cleanedBase = rawBase.replace(/[\s.]+$/g, '');
  if (!cleanedBase) return null;

  const dotIdx = cleanedBase.lastIndexOf('.');
  if (dotIdx <= 0 || dotIdx === cleanedBase.length - 1) return null;

  return cleanedBase.slice(dotIdx).toLowerCase();
}

/**
 * Retorna true somente quando a extensão final do arquivo pertence à lista
 * fechada de tipos seguros (imagens, vídeos, áudio, documentos, textos e compactados).
 */
export function isSafeToOpenInDefaultApp(filePath: string): boolean {
  const ext = extractNormalizedExtension(filePath);
  if (!ext) return false;
  return SAFE_OPEN_EXTENSIONS.has(ext);
}

/**
 * Valida se o arquivo pode ser aberto no aplicativo padrão e lança erro descritivo caso contrário.
 */
export function assertSafeToOpenInDefaultApp(filePath: string): void {
  if (!isSafeToOpenInDefaultApp(filePath)) {
    throw new Error(
      `${EXECUTABLE_OPEN_BLOCKED_NOTE}. Use "Mostrar na pasta" para inspecionar este arquivo no Explorador do Windows.`
    );
  }
}
