import { useEffect, useState } from 'react';
import { File, FileArchive, FileText, Film, Image as ImageIcon, Music } from 'lucide-react';

const IMG_EXTS = new Set(['.jpg', '.jpeg', '.png', '.gif', '.webp', '.bmp', '.tif', '.tiff', '.heic', '.heif', '.avif']);
const VID_EXTS = new Set(['.mp4', '.mkv', '.avi', '.mov', '.wmv', '.webm', '.m4v']);
const AUD_EXTS = new Set(['.mp3', '.wav', '.flac', '.aac', '.ogg', '.m4a', '.opus']);
const DOC_EXTS = new Set(['.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx', '.txt', '.md', '.csv']);
const ARC_EXTS = new Set(['.zip', '.rar', '.7z', '.tar', '.gz', '.iso']);

function iconKindForExt(ext: string): 'images' | 'videos' | 'audio' | 'documents' | 'archives' | 'other' {
  const lower = ext.toLowerCase();
  if (IMG_EXTS.has(lower)) return 'images';
  if (VID_EXTS.has(lower)) return 'videos';
  if (AUD_EXTS.has(lower)) return 'audio';
  if (DOC_EXTS.has(lower)) return 'documents';
  if (ARC_EXTS.has(lower)) return 'archives';
  return 'other';
}

const thumbCache = new Map<string, string | null>();

export function DuplicateThumbnail({
  sessionId,
  filePath,
  extension,
  size = 64,
  className = 'w-12 h-12'
}: {
  sessionId: string;
  filePath: string;
  extension: string;
  size?: number;
  className?: string;
}) {
  const key = `${sessionId}|${filePath}|${size}`;
  const [dataUrl, setDataUrl] = useState<string | null>(() => thumbCache.get(key) ?? null);

  useEffect(() => {
    if (thumbCache.has(key)) {
      setDataUrl(thumbCache.get(key) ?? null);
      return;
    }
    let cancelled = false;
    void window.coreshift.duplicates
      ?.getThumbnail?.(sessionId, filePath, size)
      .then((res) => {
        thumbCache.set(key, res.dataUrl);
        if (!cancelled) setDataUrl(res.dataUrl);
      })
      .catch(() => {
        thumbCache.set(key, null);
      });
    return () => {
      cancelled = true;
    };
  }, [key, sessionId, filePath, size]);

  const grp = iconKindForExt(extension);

  return (
    <div
      className={`${className} rounded-[var(--radius-control)] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] flex items-center justify-center overflow-hidden shrink-0`}
      aria-hidden="true"
    >
      {dataUrl ? (
        <img src={dataUrl} alt="" className="w-full h-full object-cover" loading="lazy" />
      ) : grp === 'images' ? (
        <ImageIcon className="w-5 h-5 text-[var(--text-muted)]" />
      ) : grp === 'videos' ? (
        <Film className="w-5 h-5 text-[var(--text-muted)]" />
      ) : grp === 'audio' ? (
        <Music className="w-5 h-5 text-[var(--text-muted)]" />
      ) : grp === 'documents' ? (
        <FileText className="w-5 h-5 text-[var(--text-muted)]" />
      ) : grp === 'archives' ? (
        <FileArchive className="w-5 h-5 text-[var(--text-muted)]" />
      ) : (
        <File className="w-5 h-5 text-[var(--text-muted)]" />
      )}
    </div>
  );
}
