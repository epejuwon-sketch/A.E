import { destroySession } from '@/lib/identity/cookies';
import { toPublicError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';
import { getVigilService } from '@/lib/modules/vigil';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const id = requestId(request);

  try {
    assertSameOrigin(request);
    const revoked = await destroySession();
    try {
      await getVigilService().ingestEvent(
        'owner',
        {
          category: 'session',
          severity: 'low',
          sourceModule: 'auth',
          actor: 'owner',
          resourceType: 'session',
          resourceId: null,
          outcome: 'success',
          correlationId: id,
          summary: revoked
            ? 'Owner signed out and the session was revoked.'
            : 'Sign-out requested with no active session.',
          evidence: { revoked },
          eventType: 'vigil.session.signed_out',
        },
        id,
      );
    } catch (error) {
      logger.warn('auth.vigil_audit_failed', { requestId: id, error });
    }
    logger.info('auth.logout', { requestId: id, revoked });
    return noStoreJson({ authenticated: false, revoked, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    logger.warn('auth.logout_rejected', { requestId: id, status });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
