import { requireOwnerSession } from '@/lib/modules/account';
import { getVigilService } from '@/lib/modules/vigil';
import { requireSession } from '@/lib/identity/request-session';
import { RateLimitError, toPublicError } from '@/lib/platform/errors';
import { clientAddress, noStoreJson } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';
import { createRateLimiter } from '@/lib/platform/rate-limit';

const configuredLimit = Number.parseInt(process.env.A_E_VIGIL_RATE_LIMIT ?? '', 10);
const limiter = createRateLimiter({
  limit: Number.isFinite(configuredLimit) && configuredLimit > 0 ? configuredLimit : 30,
  windowMs: 60_000,
});

export function enforceVigilRateLimit(request: Request): void {
  const decision = limiter.check(clientAddress(request));
  if (!decision.allowed) {
    throw new RateLimitError(Math.max(1, Math.ceil(decision.retryAfterMs / 1000)));
  }
}

export async function requireVigilOwner() {
  const session = await requireSession();
  requireOwnerSession(session);
  return session;
}

export async function vigilErrorResponse(
  error: unknown,
  requestId: string,
  route: string,
): Promise<Response> {
  const { status, body } = toPublicError(error);
  if (status === 401 || status === 403 || status === 429) {
    try {
      await getVigilService().ingestEvent(
        'owner',
        {
          category: status === 429 ? 'rate_limit' : 'api_security',
          severity: status === 429 ? 'high' : 'medium',
          sourceModule: 'vigil',
          actor: 'anonymous',
          resourceType: 'api_route',
          resourceId: route,
          outcome: 'denied',
          correlationId: requestId,
          summary:
            status === 429
              ? `VIGIL API rate limit denied a request to ${route}.`
              : `VIGIL API request to ${route} was denied with HTTP ${status}.`,
          evidence: { route, status },
          eventType: status === 429 ? 'vigil.rate_limit.exceeded' : 'vigil.api.security_failed',
        },
        requestId,
      );
    } catch (auditError) {
      logger.warn('vigil.api_denial_audit_failed', { route, requestId, error: auditError });
    }
  }
  if (status >= 500) logger.error('vigil.api_failed', { route, requestId, error });
  else logger.warn('vigil.api_rejected', { route, requestId, status });
  return noStoreJson({ ...body, requestId }, { status });
}
