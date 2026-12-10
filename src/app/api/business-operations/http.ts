import { requireSession } from '@/lib/identity/request-session';
import { requireBusinessOperationsOwner } from '@/lib/modules/business-operations';
import { toPublicError } from '@/lib/platform/errors';
import { noStoreJson } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

export async function requireBusinessOperationsSession(): Promise<string> {
  const session = await requireSession();
  requireBusinessOperationsOwner(session.subject);
  return session.subject;
}

export function businessOperationsErrorResponse(
  error: unknown,
  requestId: string,
  operation: string,
): Response {
  const { status, body } = toPublicError(error);
  if (status >= 500) logger.error(`business_operations.${operation}.failed`, { requestId, error });
  else
    logger.warn(`business_operations.${operation}.rejected`, { requestId, code: body.error.code });
  return noStoreJson({ ...body, requestId }, { status });
}
