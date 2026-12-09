import { requireSession } from '@/lib/identity/request-session';
import { runBackgroundTick } from '@/lib/modules/jobs';
import { RateLimitError, toPublicError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';
import { createRateLimiter } from '@/lib/platform/rate-limit';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const limiter = createRateLimiter({ limit: 12, windowMs: 60_000 });

export async function POST(request: Request) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireSession();
    const decision = limiter.check(`jobs-tick:${session.subject}`);
    if (!decision.allowed) throw new RateLimitError(Math.ceil(decision.retryAfterMs / 1000));
    const result = await runBackgroundTick();
    logger.info('jobs.manual_tick', {
      requestId: id,
      jobsQueued: result.jobsQueued,
      jobsExecuted: result.jobsExecuted,
      errors: result.errors.length,
    });
    return noStoreJson({ result, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('jobs.tick_route_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
