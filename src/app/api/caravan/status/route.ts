import { requireRole } from '@/lib/identity/authz';
import { readSession } from '@/lib/identity/cookies';
import { readCaravanLinkStatus } from '@/lib/modules/caravan';
import { toPublicError } from '@/lib/platform/errors';
import { noStoreJson, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const id = requestId(request);

  try {
    const session = await readSession();
    requireRole(session, 'admin');
    return noStoreJson({ ...readCaravanLinkStatus(), requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) {
      logger.error('caravan.status_failed', { requestId: id, error });
    } else {
      logger.warn('caravan.status_denied', { requestId: id, status });
    }
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
