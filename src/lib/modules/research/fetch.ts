import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import type { Readable } from 'node:stream';

import { getServerEnv } from '@/lib/platform/env';

import { extractPage, type ExtractedPage } from './extract';
import {
  createPinnedLookup,
  requestPinned,
  resolvePinnedAddress,
  type PinnedRequester,
} from './pinned';

export type ResearchFetcher = (input: string, init?: RequestInit) => Promise<Response>;
export type ResearchLookup = (hostname: string) => Promise<Array<{ address: string }>>;

export class ResearchFetchError extends Error {
  readonly code: string;

  constructor(code: string, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'ResearchFetchError';
    this.code = code;
  }
}

export interface FetchedPage extends ExtractedPage {
  requestedUrl: string;
  finalUrl: string;
  contentType: string;
  retrievedAt: string;
  contentChars: number;
}

const ALLOWED_CONTENT_TYPES = [
  'text/html',
  'application/xhtml+xml',
  'text/plain',
  'text/markdown',
  'application/json',
  'application/rss+xml',
  'application/atom+xml',
  'application/xml',
];

function isPrivateIpv4(address: string): boolean {
  const parts = address.split('.').map((part) => Number.parseInt(part, 10));
  if (
    parts.length !== 4 ||
    parts.some((part) => !Number.isFinite(part) || part < 0 || part > 255)
  ) {
    return true;
  }
  const [a = 0, b = 0, c = 0] = parts;
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 0 && (c === 0 || c === 2)) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 88 && c === 99) ||
    (a === 198 && (b === 18 || b === 19)) ||
    (a === 198 && b === 51 && c === 100) ||
    (a === 203 && b === 0 && c === 113) ||
    a >= 224
  );
}

function parseIpv6(value: string): number[] | null {
  const [head, tail, extra] = value.split('::');
  if (extra !== undefined) return null;
  const headParts = head ? head.split(':') : [];
  const tailParts = tail ? tail.split(':') : [];
  const missing = 8 - headParts.length - tailParts.length;
  if (missing < 0 || (tail === undefined && missing !== 0)) return null;
  const groups = [...headParts, ...Array.from({ length: missing }, () => '0'), ...tailParts];
  if (groups.length !== 8) return null;
  const parsed = groups.map((group) =>
    /^[0-9a-f]{1,4}$/i.test(group) ? Number.parseInt(group, 16) : Number.NaN,
  );
  return parsed.some((group) => !Number.isFinite(group)) ? null : parsed;
}

function ipv4FromGroups(high: number, low: number): string {
  return `${Math.floor(high / 256)}.${high % 256}.${Math.floor(low / 256)}.${low % 256}`;
}

function isPrivateIpv6(value: string): boolean {
  const groups = parseIpv6(value);
  if (!groups) return true;
  const [first = 0, second = 0, third = 0] = groups;

  if (groups.slice(0, 5).every((group) => group === 0) && groups[5] === 0xffff) {
    return isPrivateIpv4(ipv4FromGroups(groups[6] ?? 0, groups[7] ?? 0));
  }
  if (groups.slice(0, 6).every((group) => group === 0)) {
    return isPrivateIpv4(ipv4FromGroups(groups[6] ?? 0, groups[7] ?? 0));
  }

  if ((first & 0xfe00) === 0xfc00) return true;
  if ((first & 0xffc0) === 0xfe80) return true;
  if ((first & 0xff00) === 0xff00) return true;
  if ((first & 0xffc0) === 0xfec0) return true;
  if (first === 0x0100 && second === 0 && third === 0) return true;
  if (first === 0x2001 && second === 0x0db8) return true;
  if (first === 0x2001 && second === 0x0000) return true;
  if (first === 0x2001 && [0x0010, 0x0020, 0x0030].includes(second)) return true;
  if (first === 0x2001 && second === 0x0002 && third === 0) return true;
  if (first === 0x2002) return true;
  if (first === 0x64 && second === 0xff9b) return true;
  if ((first & 0xfff0) === 0x3ff0) return true;
  return false;
}

export function isPrivateAddress(address: string): boolean {
  const clean = address
    .toLowerCase()
    .replace(/%.*$/, '')
    .replace(/^\[|\]$/g, '');
  if (isIP(clean) === 0) return false;
  if (/^\d+\.\d+\.\d+\.\d+$/.test(clean)) return isPrivateIpv4(clean);

  const embedded = /(?:^|:)(\d+\.\d+\.\d+\.\d+)$/.exec(clean);
  if (embedded) {
    const ipv4 = embedded[1] ?? '';
    const prefix = clean.slice(0, clean.length - ipv4.length).replace(/:$/, '');
    if (prefix === '' || prefix === '::' || prefix === '::ffff' || prefix.endsWith(':ffff')) {
      return isPrivateIpv4(ipv4);
    }
  }

  return isPrivateIpv6(clean);
}

export function validateHttpUrl(value: string): URL {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new ResearchFetchError('invalid_url', 'The source URL is not valid.');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new ResearchFetchError(
      'unsupported_protocol',
      'Only HTTP and HTTPS sources are allowed.',
    );
  }
  if (url.username || url.password) {
    throw new ResearchFetchError('credentials_in_url', 'Source URLs must not contain credentials.');
  }
  const port = url.port === '' ? (url.protocol === 'https:' ? '443' : '80') : url.port;
  if (port !== '80' && port !== '443') {
    throw new ResearchFetchError('unsupported_port', 'Only standard web ports are allowed.');
  }
  const host = url.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal' ||
    host === '169.254.169.254'
  ) {
    throw new ResearchFetchError('private_network', 'Private and local addresses are blocked.');
  }
  if (isPrivateAddress(host)) {
    throw new ResearchFetchError('private_network', 'Private and local addresses are blocked.');
  }
  return url;
}

function decodeBody(bytes: Uint8Array, contentType: string): string {
  const charset = /charset=([^;]+)/i.exec(contentType)?.[1]?.trim().toLowerCase();
  try {
    return new TextDecoder(charset && charset !== 'utf-8' ? charset : 'utf-8').decode(bytes);
  } catch {
    return new TextDecoder('utf-8').decode(bytes);
  }
}

async function readBounded(response: Response, maxBytes: number): Promise<Uint8Array> {
  const declared = Number(response.headers.get('content-length') ?? '0');
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw new ResearchFetchError(
      'content_too_large',
      'The source exceeds the retrieval size limit.',
    );
  }
  if (!response.body) return new Uint8Array();
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        throw new ResearchFetchError(
          'content_too_large',
          'The source exceeds the retrieval size limit.',
        );
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const result = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return result;
}

export async function fetchReadablePage(
  input: string,
  options: {
    signal?: AbortSignal;
    fetcher?: ResearchFetcher;
    pinnedRequester?: PinnedRequester;
    resolver?: ResearchLookup;
    now?: () => Date;
  } = {},
): Promise<FetchedPage> {
  const env = getServerEnv();
  const fetcher = options.fetcher;
  const requester = options.pinnedRequester ?? requestPinned;
  const resolver = options.resolver ?? ((hostname: string) => lookup(hostname, { all: true }));
  const now = options.now ?? (() => new Date());
  let current = validateHttpUrl(input);
  let redirects = 0;

  for (;;) {
    const pinned = await resolvePinnedAddress(current, resolver);
    const controller = new AbortController();
    const timer = setTimeout(
      () => controller.abort(new Error('Source retrieval timed out.')),
      env.A_E_RESEARCH_TIMEOUT_MS,
    );
    timer.unref?.();
    const abort = () => controller.abort(options.signal?.reason);
    options.signal?.addEventListener('abort', abort, { once: true });
    try {
      const headers = {
        accept: 'text/html,application/xhtml+xml,text/plain,application/json;q=0.8',
        'user-agent': 'A-E-Research/1.0 (+owner-initiated research; no crawling)',
      };
      let response: {
        status: number;
        header: (name: string) => string | null;
        destroy: () => void;
        read: (maxBytes: number) => Promise<Uint8Array>;
      };
      if (fetcher) {
        const fetched = await fetcher(current.toString(), {
          method: 'GET',
          redirect: 'manual',
          headers,
          signal: controller.signal,
        });
        response = {
          status: fetched.status,
          header: (name) => fetched.headers.get(name),
          destroy: () => {
            void fetched.body?.cancel();
          },
          read: (maxBytes) => readBounded(fetched, maxBytes),
        };
      } else {
        const fetched = await requester(current, pinned, {
          signal: controller.signal,
          timeoutMs: env.A_E_RESEARCH_TIMEOUT_MS,
          headers,
          lookup: createPinnedLookup(pinned),
        });
        const contentLength = (() => {
          const value = fetched.headers['content-length'];
          return Array.isArray(value) ? (value[0] ?? '0') : (value ?? '0');
        })();
        response = {
          status: fetched.status,
          header: (name) => {
            const value = fetched.headers[name.toLowerCase()];
            return Array.isArray(value) ? (value[0] ?? null) : (value ?? null);
          },
          destroy: () => fetched.body.destroy(),
          read: (maxBytes) => readNodeBody(fetched.body, maxBytes, Number(contentLength)),
        };
      }
      const status = response.status;
      const header = response.header;
      if (status >= 300 && status < 400) {
        const location = header('location');
        response.destroy();
        if (!location) {
          throw new ResearchFetchError(
            'redirect_invalid',
            'The source returned an invalid redirect.',
          );
        }
        redirects += 1;
        if (redirects > env.A_E_RESEARCH_MAX_REDIRECTS) {
          throw new ResearchFetchError('redirect_limit', 'The source redirected too many times.');
        }
        current = validateHttpUrl(new URL(location, current).toString());
        continue;
      }
      if (status < 200 || status >= 300) {
        response.destroy();
        throw new ResearchFetchError(
          status === 401 || status === 403 ? 'source_access_denied' : 'source_unavailable',
          `The source returned HTTP ${status}.`,
        );
      }
      const contentType = (header('content-type') ?? '').toLowerCase();
      if (!ALLOWED_CONTENT_TYPES.some((allowed) => contentType.includes(allowed))) {
        response.destroy();
        throw new ResearchFetchError(
          'unsupported_content',
          'The source is not readable text, HTML, JSON, RSS or XML.',
        );
      }
      const bytes = await response.read(env.A_E_RESEARCH_MAX_PAGE_BYTES);
      const body = decodeBody(bytes, contentType);
      if (body.trim() === '') {
        throw new ResearchFetchError('empty_source', 'The source contained no readable text.');
      }
      const extracted = extractPage({
        url: current.toString(),
        contentType,
        body,
        maxChars: env.A_E_RESEARCH_MAX_CONTENT_CHARS,
      });
      if (extracted.text.trim() === '') {
        throw new ResearchFetchError('empty_source', 'The source contained no readable text.');
      }
      return {
        ...extracted,
        requestedUrl: input,
        finalUrl: current.toString(),
        contentType,
        retrievedAt: now().toISOString(),
        contentChars: extracted.text.length,
      };
    } catch (error) {
      if (options.signal?.aborted) {
        throw new ResearchFetchError('cancelled', 'Source retrieval was cancelled.', {
          cause: error,
        });
      }
      if (error instanceof ResearchFetchError) throw error;
      if (controller.signal.aborted) {
        throw new ResearchFetchError('timeout', 'Source retrieval timed out.', { cause: error });
      }
      throw new ResearchFetchError('fetch_failed', 'The source could not be retrieved.', {
        cause: error,
      });
    } finally {
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', abort);
    }
  }
}

async function readNodeBody(
  body: Readable,
  maxBytes: number,
  declared: number,
): Promise<Uint8Array> {
  if (Number.isFinite(declared) && declared > maxBytes) {
    body.destroy();
    throw new ResearchFetchError(
      'content_too_large',
      'The source exceeds the retrieval size limit.',
    );
  }
  const chunks: Uint8Array[] = [];
  let total = 0;
  for await (const chunk of body as AsyncIterable<Uint8Array>) {
    const value =
      typeof chunk === 'string' ? new TextEncoder().encode(chunk) : new Uint8Array(chunk);
    total += value.byteLength;
    if (total > maxBytes) {
      body.destroy();
      throw new ResearchFetchError(
        'content_too_large',
        'The source exceeds the retrieval size limit.',
      );
    }
    chunks.push(value);
  }
  const result = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return result;
}
