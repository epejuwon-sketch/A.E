import { requireSession } from '@/lib/identity/request-session';
import { requireBusinessOwner } from '@/lib/modules/business-intelligence';
import { toPublicError } from '@/lib/platform/errors';
import { noStoreJson } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

export async function requireBusinessSession(): Promise<string> {
  const session = await requireSession();
  requireBusinessOwner(session.subject);
  return session.subject;
}

export function businessErrorResponse(
  error: unknown,
  requestId: string,
  operation: string,
): Response {
  const { status, body } = toPublicError(error);
  if (status >= 500) logger.error(`business.${operation}.failed`, { requestId, error });
  else logger.warn(`business.${operation}.rejected`, { requestId, code: body.error.code });
  return noStoreJson({ ...body, requestId }, { status });
}
