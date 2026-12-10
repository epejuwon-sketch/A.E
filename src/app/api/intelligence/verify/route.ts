import { requireSession } from '@/lib/identity/request-session';
import { getDefaultProvider, isProviderError } from '@/lib/modules/intelligence';
import { toPublicError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';
import { createRateLimiter } from '@/lib/platform/rate-limit';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const verifyLimiter = createRateLimiter({ limit: 10, windowMs: 60_000 });

export async function POST(request: Request) {
  const id = requestId(request);

  try {
    assertSameOrigin(request);
    const session = await requireSession();
    const decision = verifyLimiter.check(session.subject);
    if (!decision.allowed) {
      return noStoreJson(
        {
          error: {
            code: 'rate_limited',
            message: 'Too many verification attempts. Wait a minute and try again.',
          },
          requestId: id,
        },
        {
          status: 429,
          headers: { 'retry-after': String(Math.ceil(decision.retryAfterMs / 1000)) },
        },
      );
    }

    const provider = getDefaultProvider();
    const startedAt = Date.now();
    try {
      const result = await provider.verify();
      return noStoreJson({ ...result, requestId: id });
    } catch (error) {
      const status = await provider.status();
      const providerError = isProviderError(error) ? error : null;
      logger.warn('intelligence.verification_rejected', {
        requestId: id,
        code: providerError?.code ?? 'unavailable',
        state: status.state,
      });
      return noStoreJson({
        status,
        latencyMs: Date.now() - startedAt,
        error: providerError
          ? {
              code: providerError.code,
              message: providerError.publicMessage,
              retryable: providerError.retryable,
            }
          : { code: 'unavailable', message: 'Gemini verification failed.', retryable: true },
        requestId: id,
      });
    }
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('intelligence.verify_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
