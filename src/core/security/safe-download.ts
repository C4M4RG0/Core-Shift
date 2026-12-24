import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';

export interface SafeDownloadOptions {
  /** Valida cada URL inicial e cada destino de redirecionamento contra a allowlist oficial. */
  validateUrl: (rawUrl: string) => void;
  maxRedirects?: number;
  /** Tempo máximo sem receber nenhum dado antes de abortar (padrão: 30 s). */
  inactivityTimeoutMs?: number;
  onProgress?: (pct: number) => void;
  signal?: AbortSignal;
}

/**
 * Baixa um arquivo oficial com segurança usando `stream/promises` (`pipeline`):
 * - valida a URL inicial e cada redirecionamento contra a allowlist;
 * - aplica tempo limite por inatividade (rearmado a cada bloco recebido);
 * - confere o total de bytes recebidos contra `Content-Length` quando informado;
 * - suporta cancelamento via `AbortSignal`;
 * - remove o arquivo parcial em qualquer erro, truncamento, inatividade ou cancelamento.
 */
export async function downloadOfficialFileSafe(
  urlStr: string,
  destPath: string,
  opts: SafeDownloadOptions
): Promise<{ bytesReceived: number }> {
  const maxRedirects = opts.maxRedirects ?? 5;
  const inactivityTimeoutMs = Math.max(100, opts.inactivityTimeoutMs ?? 30_000);

  const runHop = async (currentUrl: string, hopsLeft: number): Promise<{ bytesReceived: number }> => {
    opts.validateUrl(currentUrl);
    if (opts.signal?.aborted) {
      throw new Error('DOWNLOAD_ABORTED: Download cancelado.');
    }

    const parsed = new URL(currentUrl);
    const client = parsed.protocol === 'http:' ? http : https;

    return new Promise((resolve, reject) => {
      let settled = false;
      let inactivityTimer: NodeJS.Timeout | null = null;
      let req: http.ClientRequest | null = null;
      let activeRes: http.IncomingMessage | null = null;

      const clearInactivity = () => {
        if (inactivityTimer) {
          clearTimeout(inactivityTimer);
          inactivityTimer = null;
        }
      };

      const cleanupPartial = async () => {
        try {
          await fs.promises.unlink(destPath);
        } catch {
          // arquivo pode não existir ainda
        }
      };

      const fail = (err: unknown) => {
        if (settled) return;
        settled = true;
        clearInactivity();
        opts.signal?.removeEventListener('abort', onAbort);
        try {
          activeRes?.destroy();
        } catch {
          // ignore
        }
        try {
          req?.destroy();
        } catch {
          // ignore
        }
        void cleanupPartial().finally(() => {
          reject(err instanceof Error ? err : new Error(String(err)));
        });
      };

      const armInactivity = () => {
        clearInactivity();
        inactivityTimer = setTimeout(() => {
          fail(
            new Error(
              `DOWNLOAD_INACTIVITY_TIMEOUT: Tempo limite por inatividade excedido (${inactivityTimeoutMs} ms) durante o download.`
            )
          );
        }, inactivityTimeoutMs);
      };

      const onAbort = () => {
        fail(new Error('DOWNLOAD_ABORTED: Download cancelado pelo usuário.'));
      };
      opts.signal?.addEventListener('abort', onAbort, { once: true });

      armInactivity();
      req = client.get(currentUrl, { headers: { 'User-Agent': 'CoreShift/3.0' } }, (res) => {
        activeRes = res;
        armInactivity();

        const status = res.statusCode ?? 0;
        if (status >= 300 && status < 400 && res.headers.location) {
          res.resume();
          clearInactivity();
          opts.signal?.removeEventListener('abort', onAbort);
          if (hopsLeft <= 0) {
            fail(new Error('Número máximo de redirecionamentos excedido no download oficial.'));
            return;
          }
          const nextUrl = new URL(res.headers.location, currentUrl).toString();
          settled = true;
          runHop(nextUrl, hopsLeft - 1).then(resolve, reject);
          return;
        }

        if (status !== 200) {
          res.resume();
          fail(new Error(`Falha ao baixar arquivo oficial (HTTP ${status}).`));
          return;
        }

        const expectedHeader = res.headers['content-length'];
        const expectedBytes = expectedHeader ? Number(expectedHeader) : 0;
        let bytesReceived = 0;

        const meter = new Transform({
          transform(chunk: Buffer, _enc, cb) {
            armInactivity();
            bytesReceived += chunk.length;
            if (expectedBytes > 0) {
              opts.onProgress?.(Math.min(100, Math.round((bytesReceived / expectedBytes) * 100)));
            }
            cb(null, chunk);
          }
        });

        const out = fs.createWriteStream(destPath);
        pipeline(res, meter, out)
          .then(() => {
            if (settled) return;
            clearInactivity();
            opts.signal?.removeEventListener('abort', onAbort);
            if (expectedBytes > 0 && bytesReceived !== expectedBytes) {
              fail(
                new Error(
                  `DOWNLOAD_TRUNCATED: Conexão encerrada antes do fim do arquivo (recebidos ${bytesReceived} de ${expectedBytes} bytes).`
                )
              );
              return;
            }
            settled = true;
            resolve({ bytesReceived });
          })
          .catch((pipeErr) => {
            fail(pipeErr);
          });
      });

      req.on('error', (err) => fail(err));
    });
  };

  return runHop(urlStr, maxRedirects);
}
