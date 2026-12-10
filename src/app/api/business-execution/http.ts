import { requireBusinessOperationsSession } from '@/app/api/business-operations/http';
import { getBusinessExecutionService } from '@/lib/modules/business-execution';
import { RateLimitError, toPublicError } from '@/lib/platform/errors';
import { noStoreJson } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';
import { createRateLimiter } from '@/lib/platform/rate-limit';

const configuredLimit = Number.parseInt(process.env.A_E_EXECUTION_RATE_LIMIT ?? '', 10);
const limiter = createRateLimiter({
  limit: Number.isFinite(configuredLimit) && configuredLimit > 0 ? configuredLimit : 60,
  windowMs: 60_000,
});

export async function requireBusinessExecutionSession(options: { write?: boolean } = {}) {
  const ownerId = await requireBusinessOperationsSession();
  if (options.write) {
    const decision = limiter.check(`business-execution:${ownerId}`);
    if (!decision.allowed) {
      throw new RateLimitError(Math.max(1, Math.ceil(decision.retryAfterMs / 1_000)));
    }
  }
  return ownerId;
}

export async function auditExecutionDenial(
  ownerId: string,
  requestId: string,
  route: string,
  status: number,
): Promise<void> {
  if (![401, 403, 429].includes(status)) return;
  try {
    await getBusinessExecutionService().auditDenial?.(ownerId, {
      route,
      requestId,
      status,
    });
  } catch (error) {
    logger.warn('business_execution.denial_audit_failed', { route, requestId, error });
  }
}

export function businessExecutionErrorResponse(
  error: unknown,
  requestId: string,
  operation: string,
): Response {
  const { status, body } = toPublicError(error);
  if (status >= 500) logger.error(`business_execution.${operation}.failed`, { requestId, error });
  else
    logger.warn(`business_execution.${operation}.rejected`, {
      requestId,
      code: body.error.code,
    });
  return noStoreJson({ ...body, requestId }, { status });
}
