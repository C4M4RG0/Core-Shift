export const UNAVAILABLE = 'Não disponível';

export function formatBytes(bytes: number | null | undefined, decimals = 1): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes) || bytes < 0) return UNAVAILABLE;
  if (bytes === 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const idx = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const val = bytes / Math.pow(1024, idx);
  return `${val.toFixed(idx === 0 ? 0 : decimals)} ${units[idx]}`;
}

export function formatBytesPerSec(bps: number | null | undefined): string {
  if (bps === null || bps === undefined || !Number.isFinite(bps) || bps < 0) return UNAVAILABLE;
  return `${formatBytes(bps, 1)}/s`;
}

export function formatPercent(pct: number | null | undefined, decimals = 1): string {
  if (pct === null || pct === undefined || !Number.isFinite(pct)) return UNAVAILABLE;
  return `${pct.toFixed(decimals)}%`;
}

export function formatFreqMHz(mhz: number | null | undefined): string {
  if (mhz === null || mhz === undefined || !Number.isFinite(mhz) || mhz <= 0) return UNAVAILABLE;
  if (mhz >= 1000) return `${(mhz / 1000).toFixed(2)} GHz`;
  return `${Math.round(mhz)} MHz`;
}

export function formatTempC(c: number | null | undefined): string {
  if (c === null || c === undefined || !Number.isFinite(c)) return UNAVAILABLE;
  return `${c.toFixed(1)} °C`;
}

export function formatUptime(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds) || seconds < 0) return UNAVAILABLE;
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (d > 0) return `${d}d ${h}h ${m}m`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

export function formatDateTime(ts: number | string | null | undefined): string {
  if (ts === null || ts === undefined) return UNAVAILABLE;
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return UNAVAILABLE;
  return d.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'medium' });
}

export function formatTimeShort(ts: number): string {
  return new Date(ts).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

export function textOrUnavailable(val: string | number | null | undefined): string {
  if (val === null || val === undefined || String(val).trim() === '') return UNAVAILABLE;
  return String(val);
}
