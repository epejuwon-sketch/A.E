import { getPreviewService } from '@/lib/modules/development/preview';
import { proxyPreviewRequest } from '@/lib/modules/development/preview/proxy';
import {
  assertPreviewHost,
  safePreviewPath,
  verificationBasePath,
} from '@/lib/modules/development/preview/routing';
import { getServerEnv } from '@/lib/platform/env';
import { toPublicError } from '@/lib/platform/errors';
import { noStoreJson, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';
import { createRateLimiter } from '@/lib/platform/rate-limit';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface RouteContext {
  params: Promise<{ token: string; path?: string[] }>;
}

const limiter = createRateLimiter({
  limit: getServerEnv().A_E_PREVIEW_RATE_LIMIT,
  windowMs: 60_000,
});

async function handle(request: Request, context: RouteContext): Promise<Response> {
  const id = requestId(request);
  try {
    assertPreviewHost(request);
    const grant = request.headers.get('x-ae-preview-grant') ?? '';
    const { token, path: segments } = await context.params;
    const preview = await getPreviewService().authorizeVerification(token, grant);
    const decision = limiter.check(`verification:${preview.id}`);
    if (!decision.allowed) {
      return new Response('Too many preview requests. Try again shortly.', {
        status: 429,
        headers: { 'retry-after': String(Math.ceil(decision.retryAfterMs / 1_000)) },
      });
    }
    const result = await proxyPreviewRequest(
      request,
      preview,
      getPreviewService().socketPathFor(preview),
      verificationBasePath(token),
      safePreviewPath(segments),
    );
    return new Response(request.method === 'HEAD' ? null : new Uint8Array(result.body), {
      status: result.status,
      headers: result.headers,
    });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) {
      logger.error('preview.verification_proxy_failed', { requestId: id, error });
      return new Response('The preview is temporarily unavailable.', {
        status: 502,
        headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' },
      });
    }
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}

export function GET(request: Request, context: RouteContext) {
  return handle(request, context);
}

export function HEAD(request: Request, context: RouteContext) {
  return handle(request, context);
}
