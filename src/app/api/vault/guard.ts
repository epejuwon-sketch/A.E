import { requireOwnerSession } from '@/lib/modules/account';
import { requireSession } from '@/lib/identity/request-session';
import { RateLimitError, toPublicError } from '@/lib/platform/errors';
import { noStoreJson } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';
import { createRateLimiter } from '@/lib/platform/rate-limit';

const configuredLimit = Number.parseInt(process.env.A_E_CREDENTIAL_RATE_LIMIT ?? '', 10);
const limiter = createRateLimiter({
  limit: Number.isFinite(configuredLimit) && configuredLimit > 0 ? configuredLimit : 30,
  windowMs: 60_000,
});

export async function requireVaultOwnerRead() {
  const session = await requireSession();
  requireOwnerSession(session);
  return session;
}

export async function requireVaultOwnerWrite() {
  const session = await requireSession();
  requireOwnerSession(session);
  const decision = limiter.check(session.subject);
  if (!decision.allowed) {
    throw new RateLimitError(Math.max(1, Math.ceil(decision.retryAfterMs / 1_000)));
  }
  return session;
}

export function vaultErrorResponse(
  error: unknown,
  requestIdValue: string,
  route: string,
): Response {
  const { status, body } = toPublicError(error);
  if (status >= 500) {
    logger.error('vault.api_failed', { route, requestId: requestIdValue, error });
  } else {
    logger.warn('vault.api_rejected', { route, requestId: requestIdValue, status });
  }
  return noStoreJson({ ...body, requestId: requestIdValue }, { status });
}
