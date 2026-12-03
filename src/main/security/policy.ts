import { readFile } from 'node:fs/promises';
import { extname, normalize, relative, resolve } from 'node:path';
import type { BrowserWindow, IpcMainInvokeEvent, Session } from 'electron';
import { APP_HOST, APP_PROTOCOL, EXTERNAL_URL_ALLOWLIST } from '@shared/constants/app';

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
  '.woff2': 'font/woff2'
};

export function buildCspHeader(isDev: boolean): string {
  if (isDev) {
    return [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline'",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data:",
      "font-src 'self' data:",
      "connect-src 'self' ws://localhost:* http://localhost:*",
      "object-src 'none'",
      "base-uri 'self'",
      "frame-ancestors 'none'",
      "form-action 'none'"
    ].join('; ');
  }
  return [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self'",
    "connect-src 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    "frame-ancestors 'none'",
    "form-action 'none'"
  ].join('; ');
}

export function isTrustedOrigin(rawUrl: string, devRendererUrl?: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (devRendererUrl) {
      const dev = new URL(devRendererUrl);
      if (parsed.origin === dev.origin && (dev.hostname === 'localhost' || dev.hostname === '127.0.0.1')) {
        return true;
      }
    }
    return parsed.protocol === `${APP_PROTOCOL}:` && parsed.hostname === APP_HOST;
  } catch {
    return false;
  }
}

export function validateIpcSender(
  event: IpcMainInvokeEvent,
  getMainWindow: () => BrowserWindow | null,
  devRendererUrl?: string
): boolean {
  const win = getMainWindow();
  if (!win || win.isDestroyed()) return false;
  if (event.sender.id !== win.webContents.id) return false;
  const frameUrl = event.senderFrame?.url ?? event.sender.getURL();
  return isTrustedOrigin(frameUrl, devRendererUrl);
}

export function isAllowedExternalUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== 'https:') return false;
    const host = u.hostname.toLowerCase();
    return EXTERNAL_URL_ALLOWLIST.some((allowed) => host === allowed || host.endsWith(`.${allowed}`));
  } catch {
    return false;
  }
}

export function hardenSession(session: Session, isDev: boolean): void {
  const csp = buildCspHeader(isDev);

  session.webRequest.onHeadersReceived((details, callback) => {
    const headers = {
      ...details.responseHeaders,
      'Content-Security-Policy': [csp],
      'X-Content-Type-Options': ['nosniff'],
      'Referrer-Policy': ['no-referrer']
    };
    callback({ responseHeaders: headers });
  });

  // Nega qualquer pedido de permissão do Chromium (câmera, microfone, geolocalização, etc.)
  session.setPermissionRequestHandler((_webContents, _permission, callback) => callback(false));
  session.setPermissionCheckHandler(() => false);
}

/**
 * Resolve uma URL do protocolo `app://coreshift/...` para um arquivo estritamente
 * contido em `rendererRoot`, prevenindo traversal (`..`).
 */
export function resolveRendererAsset(requestUrl: string, rendererRoot: string): string | null {
  try {
    // Rejeita explicitamente tentativas de traversal na URL bruta ou codificada
    const rawDecoded = decodeURIComponent(requestUrl);
    if (/(^|[\\/])\.\.([\\/]|$)/.test(rawDecoded) || rawDecoded.includes('\\')) return null;

    const u = new URL(requestUrl);
    if (u.protocol !== `${APP_PROTOCOL}:` || u.hostname !== APP_HOST) return null;
    let pathname = decodeURIComponent(u.pathname);
    if (pathname === '/' || pathname === '') pathname = '/index.html';
    const rootAbs = resolve(rendererRoot);
    const targetAbs = resolve(rootAbs, normalize(pathname).replace(/^[/\\]+/, ''));
    const rel = relative(rootAbs, targetAbs);
    if (rel.startsWith('..') || resolve(rootAbs, rel) !== targetAbs) return null;
    return targetAbs;
  } catch {
    return null;
  }
}

export async function serveRendererAsset(requestUrl: string, rendererRoot: string): Promise<Response> {
  const filePath = resolveRendererAsset(requestUrl, rendererRoot);
  if (!filePath) {
    return new Response('Forbidden', { status: 403 });
  }
  try {
    const data = await readFile(filePath);
    const mime = MIME_TYPES[extname(filePath).toLowerCase()] ?? 'application/octet-stream';
    return new Response(new Uint8Array(data), {
      status: 200,
      headers: {
        'Content-Type': mime,
        'X-Content-Type-Options': 'nosniff'
      }
    });
  } catch {
    return new Response('Not Found', { status: 404 });
  }
}
