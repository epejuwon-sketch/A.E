import { requireSession } from '@/lib/identity/request-session';
import { getGoogleIntegrationService, requireGoogleOwner } from '@/lib/modules/google';
import { toPublicError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(request: Request) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireSession();
    requireGoogleOwner(session.subject);
    const status = await getGoogleIntegrationService().disconnectAccount(session.subject);
    logger.info('google.account.disconnected', { requestId: id });
    return noStoreJson({ status, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('google.account.disconnect_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
