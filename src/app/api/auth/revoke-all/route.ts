import { createSessionRegistry } from '@/lib/identity/session-registry';
import { requireSession } from '@/lib/identity/request-session';
import { destroySession } from '@/lib/identity/cookies';
import { getDatabase } from '@/lib/db';
import { toPublicError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

export const dynamic = 'force-dynamic';

/** Revokes every session for the signed-in subject, including this one. */
export async function POST(request: Request) {
  const id = requestId(request);

  try {
    assertSameOrigin(request);
    const session = await requireSession();
    const revoked = createSessionRegistry(getDatabase()).revokeAllForSubject(session.subject);
    await destroySession();

    logger.info('auth.sessions_revoked', {
      requestId: id,
      subject: session.subject,
      revoked,
    });

    return noStoreJson({ revoked, authenticated: false, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    logger.warn('auth.revoke_all_rejected', { requestId: id, status });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
