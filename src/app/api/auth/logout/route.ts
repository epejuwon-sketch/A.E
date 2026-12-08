import { destroySession } from '@/lib/identity/cookies';
import { toPublicError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const id = requestId(request);

  try {
    assertSameOrigin(request);
    const revoked = await destroySession();
    logger.info('auth.logout', { requestId: id, revoked });
    return noStoreJson({ authenticated: false, revoked, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    logger.warn('auth.logout_rejected', { requestId: id, status });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
