import http from 'node:http';

import type { PreviewProviderHealth } from './types';

export interface SocketHttpResponse {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: Buffer;
  truncated: boolean;
}

export interface SocketHttpOptions {
  socketPath: string;
  path?: string;
  method?: 'GET' | 'HEAD';
  timeoutMs: number;
  maxBytes?: number;
  headers?: Record<string, string>;
}

export function requestPreviewSocket(options: SocketHttpOptions): Promise<SocketHttpResponse> {
  return new Promise((resolve, reject) => {
    const maxBytes = Math.min(options.maxBytes ?? 5 * 1024 * 1024, 10 * 1024 * 1024);
    const request = http.request(
      {
        socketPath: options.socketPath,
        path: options.path ?? '/',
        method: options.method ?? 'GET',
        timeout: options.timeoutMs,
        headers: {
          host: 'preview',
          connection: 'close',
          'user-agent': 'A-E-Preview/1.0',
          accept:
            'text/html,application/xhtml+xml,text/css,application/javascript,image/*,*/*;q=0.8',
          ...options.headers,
        },
      },
      (response) => {
        const chunks: Buffer[] = [];
        let size = 0;
        let truncated = false;
        response.on('data', (chunk: Buffer) => {
          size += chunk.length;
          if (size > maxBytes) {
            truncated = true;
            request.destroy(new Error('Preview response exceeded the size limit.'));
            return;
          }
          chunks.push(chunk);
        });
        response.on('end', () => {
          resolve({
            status: response.statusCode ?? 0,
            headers: response.headers,
            body: Buffer.concat(chunks),
            truncated,
          });
        });
      },
    );
    request.on('timeout', () => request.destroy(new Error('Preview request timed out.')));
    request.on('error', reject);
    request.end();
  });
}

export async function checkPreviewHealth(
  socketPath: string,
  timeoutMs: number,
): Promise<PreviewProviderHealth> {
  const started = Date.now();
  try {
    const response = await requestPreviewSocket({
      socketPath,
      path: '/',
      timeoutMs,
      maxBytes: 512 * 1024,
    });
    const latencyMs = Date.now() - started;
    const contentType = String(response.headers['content-type'] ?? '');
    const body = response.body.toString('utf8').slice(0, 8_000);
    if (response.status < 200 || response.status >= 400) {
      return {
        state: 'unhealthy',
        httpStatus: response.status,
        latencyMs,
        detail: `The preview returned HTTP ${response.status}.`,
      };
    }
    if (!/text\/html|application\/xhtml/i.test(contentType)) {
      return {
        state: 'degraded',
        httpStatus: response.status,
        latencyMs,
        detail: 'The preview responded, but the root document was not HTML.',
      };
    }
    if (!/<html|<!doctype html/i.test(body)) {
      return {
        state: 'degraded',
        httpStatus: response.status,
        latencyMs,
        detail: 'The preview returned an HTML content type without an HTML document.',
      };
    }
    return {
      state: 'healthy',
      httpStatus: response.status,
      latencyMs,
      detail: 'The preview returned an HTML document.',
    };
  } catch (error) {
    return {
      state: 'unavailable',
      httpStatus: null,
      latencyMs: Date.now() - started,
      detail: error instanceof Error ? error.message : 'The preview health check failed.',
    };
  }
}
