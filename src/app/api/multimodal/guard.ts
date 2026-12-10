import { requireOwnerSession } from '@/lib/modules/account';
import { requireSession } from '@/lib/identity/request-session';
import { RateLimitError, toPublicError } from '@/lib/platform/errors';
import { noStoreJson } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';
import { createRateLimiter } from '@/lib/platform/rate-limit';

const configuredLimit = Number.parseInt(process.env.A_E_MULTIMODAL_RATE_LIMIT ?? '', 10);
const limiter = createRateLimiter({
  limit: Number.isFinite(configuredLimit) && configuredLimit > 0 ? configuredLimit : 12,
  windowMs: 60_000,
});

/** Read-only multimodal surfaces remain owner-only but do not consume mutation quota. */
export async function requireMultimodalOwnerRead() {
  const session = await requireSession();
  requireOwnerSession(session);
  return session;
}

/** Multimodal mutation routes are owner-only and rate-limited per owner. */
export async function requireMultimodalOwner() {
  const session = await requireSession();
  requireOwnerSession(session);
  const decision = limiter.check(session.subject);
  if (!decision.allowed) {
    throw new RateLimitError(Math.max(1, Math.ceil(decision.retryAfterMs / 1000)));
  }
  return session;
}

export function multimodalErrorResponse(
  error: unknown,
  requestIdValue: string,
  route: string,
): Response {
  const { status, body } = toPublicError(error);
  if (status >= 500)
    logger.error('multimodal.api_failed', { route, requestId: requestIdValue, error });
  else logger.warn('multimodal.api_rejected', { route, requestId: requestIdValue, status });
  return noStoreJson({ ...body, requestId: requestIdValue }, { status });
}
