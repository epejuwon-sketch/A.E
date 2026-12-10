import { NextResponse, type NextRequest } from 'next/server';

function createNonce(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

/**
 * Adds a nonce-based Content Security Policy to every document response and a
 * request id for audit correlation. Next.js applies the nonce to its own
 * scripts because the policy is present on the request headers.
 */
export function middleware(request: NextRequest): NextResponse {
  const nonce = createNonce();
  const isDevelopment = process.env.NODE_ENV !== 'production';
  const isGamePreview = /^\/api\/game-studio\/projects\/[^/]+\/preview$/.test(
    request.nextUrl.pathname,
  );

  const policy = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDevelopment ? " 'unsafe-eval'" : ''}`,
    // Inline style attributes are used by React for dynamic layout values.
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    `connect-src 'self'${isDevelopment ? ' ws: wss:' : ''}`,
    "media-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "manifest-src 'self'",
    "worker-src 'self' blob:",
    'upgrade-insecure-requests',
  ].join('; ');

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-nonce', nonce);
  requestHeaders.set('content-security-policy', policy);

  const suppliedRequestId = request.headers.get('x-request-id');
  const requestId =
    suppliedRequestId && /^[A-Za-z0-9._-]{8,128}$/.test(suppliedRequestId)
      ? suppliedRequestId
      : crypto.randomUUID();

  if (isGamePreview) {
    const response = NextResponse.next();
    response.headers.set('content-security-policy', "frame-ancestors 'self'");
    response.headers.set('x-request-id', requestId);
    return response;
  }

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set('content-security-policy', policy);
  response.headers.set('x-request-id', requestId);
  return response;
}

export const config = {
  matcher: [
    {
      source:
        '/((?!_next/static|_next/image|favicon.ico|icons/|manifest.webmanifest|api/preview).*)',
      missing: [
        { type: 'header', key: 'next-router-prefetch' },
        { type: 'header', key: 'purpose', value: 'prefetch' },
      ],
    },
  ],
};
