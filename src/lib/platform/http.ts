import type { z } from 'zod';

import { getServerEnv } from './env';
import { AuthorizationError, ValidationError } from './errors';

const MAX_BODY_BYTES = 32 * 1024;
export const FILE_BODY_BYTES = 1_100_000;
const REQUEST_ID_PATTERN = /^[A-Za-z0-9._-]{8,128}$/;

export function requestId(request: Request): string {
  const supplied = request.headers.get('x-request-id');
  if (supplied && REQUEST_ID_PATTERN.test(supplied)) return supplied;
  return crypto.randomUUID();
}

export function clientAddress(
  request: Request,
  trustProxy = getServerEnv().A_E_TRUST_PROXY,
): string {
  if (!trustProxy) return 'direct';
  const forwarded = request.headers.get('x-forwarded-for');
  const first = forwarded?.split(',')[0]?.trim();
  if (first) return first;
  return request.headers.get('x-real-ip') ?? 'unknown';
}

/**
 * Rejects cross-site state-changing requests. SameSite=Lax cookies are the
 * second layer; this check also covers deployments behind a shared domain.
 */
export function assertSameOrigin(request: Request): void {
  const origin = request.headers.get('origin');
  if (origin) {
    let originHost: string;
    try {
      originHost = new URL(origin).host;
    } catch {
      throw new AuthorizationError('Malformed Origin header.');
    }
    const requestHost = request.headers.get('host') ?? new URL(request.url).host;
    if (originHost !== requestHost) {
      throw new AuthorizationError('Cross-origin request rejected.');
    }
  }

  const fetchSite = request.headers.get('sec-fetch-site');
  if (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'none') {
    throw new AuthorizationError('Cross-site request rejected.');
  }
}

async function readBoundedText(request: Request, maxBytes: number): Promise<string> {
  const declaredLength = Number(request.headers.get('content-length') ?? '0');
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
    throw new ValidationError('Request body too large.');
  }

  if (!request.body) return '';
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw new ValidationError('Request body too large.');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks, total).toString('utf8');
}

function parseJson<T>(text: string, schema: z.ZodType<T>): T {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new ValidationError('Malformed JSON body.');
  }

  const result = schema.safeParse(parsed);
  if (!result.success) {
    throw new ValidationError('Request body failed validation.', {
      issues: result.error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      })),
    });
  }
  return result.data;
}

export async function readJsonBody<T>(
  request: Request,
  schema: z.ZodType<T>,
  maxBytes = MAX_BODY_BYTES,
): Promise<T> {
  const text = await readBoundedText(request, maxBytes);
  if (text.trim() === '') throw new ValidationError('Request body must be JSON.');
  return parseJson(text, schema);
}

/** Returns null when the body is empty; validation still applies when present. */
export async function readOptionalJsonBody<T>(
  request: Request,
  schema: z.ZodType<T>,
  maxBytes = MAX_BODY_BYTES,
): Promise<T | null> {
  const text = await readBoundedText(request, maxBytes);
  if (text.trim() === '') return null;
  return parseJson(text, schema);
}

export function noStoreJson(body: unknown, init: ResponseInit = {}): Response {
  const headers = new Headers(init.headers);
  headers.set('content-type', 'application/json; charset=utf-8');
  headers.set('cache-control', 'no-store, max-age=0');
  return new Response(JSON.stringify(body), { ...init, headers });
}
