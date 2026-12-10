import type { PreviewRecord } from './types';
import { requestPreviewSocket } from './health';

const MAX_RESPONSE_BYTES = 5 * 1024 * 1024;

function escapeAttribute(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;');
}

function rewriteHtml(body: Buffer, basePath: string): Buffer {
  const text = body.toString('utf8');
  const base = `<base href="${escapeAttribute(basePath)}/">`;
  const withBase = /<head([^>]*)>/i.test(text)
    ? text.replace(/<head([^>]*)>/i, `<head$1>${base}`)
    : `${base}${text}`;
  const withCors = withBase.replace(
    /<(link|script)([^>]*?)(href|src)=/gi,
    (match, tag: string, rest: string, attribute: string) =>
      /\bcrossorigin\b/i.test(rest) ? match : `<${tag}${rest}crossorigin="anonymous" ${attribute}=`,
  );
  const rewritten = withCors.replace(
    /\b(src|href|action)=(["'])\/(?!\/)([^"']*)\2/gi,
    (match, attribute: string, quote: string, rest: string) => {
      if (rest.startsWith(basePath.slice(1))) return match;
      return `${attribute}=${quote}${basePath}/${rest}${quote}`;
    },
  );
  return Buffer.from(rewritten, 'utf8');
}

export interface PreviewProxyResult {
  status: number;
  headers: Headers;
  body: Buffer;
}

export async function proxyPreviewRequest(
  request: Request,
  preview: PreviewRecord,
  socketPath: string,
  basePath: string,
  pathname: string,
): Promise<PreviewProxyResult> {
  const method = request.method === 'HEAD' ? 'HEAD' : 'GET';
  const query = new URL(request.url).search;
  const response = await requestPreviewSocket({
    socketPath,
    path: `${pathname}${query}`,
    method,
    timeoutMs: preview.resourceLimits.healthTimeoutMs,
    maxBytes: MAX_RESPONSE_BYTES,
    headers: {
      accept: request.headers.get('accept') ?? '*/*',
      'accept-language': request.headers.get('accept-language') ?? 'en',
    },
  });
  const requestUrl = new URL(request.url);
  const forwardedHost = request.headers.get('x-forwarded-host');
  const host = forwardedHost ?? request.headers.get('host') ?? requestUrl.host;
  const forwardedProto = request.headers.get('x-forwarded-proto');
  const protocol = forwardedProto ?? requestUrl.protocol.replace(':', '');
  const origin = `${protocol}://${host}`;
  const contentType = String(response.headers['content-type'] ?? 'application/octet-stream');
  let body = response.body;
  if (/text\/html|application\/xhtml/i.test(contentType)) {
    body = rewriteHtml(body, basePath);
  }
  const headers = new Headers({
    'content-type': contentType,
    'content-length': String(body.length),
    'cache-control': 'no-store, max-age=0',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
    'x-frame-options': 'DENY',
    'cross-origin-resource-policy': 'cross-origin',
    'access-control-allow-origin': '*',
    'content-security-policy': [
      `default-src ${origin}`,
      `script-src ${origin} 'unsafe-inline'`,
      `style-src ${origin} 'unsafe-inline'`,
      `img-src ${origin} data: blob:`,
      `font-src ${origin} data:`,
      `media-src ${origin}`,
      `connect-src ${origin}`,
      "frame-src 'none'",
      "object-src 'none'",
      `base-uri ${origin}`,
      "form-action 'none'",
      "frame-ancestors 'none'",
      'sandbox allow-scripts',
    ].join('; '),
  });
  return { status: response.status, headers, body };
}
