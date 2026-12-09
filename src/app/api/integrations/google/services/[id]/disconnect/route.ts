import { requireSession } from '@/lib/identity/request-session';
import { getGoogleIntegrationService, requireGoogleOwner } from '@/lib/modules/google';
import { toPublicError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireSession();
    requireGoogleOwner(session.subject);
    const { id: serviceId } = await params;
    const status = await getGoogleIntegrationService().disconnect(session.subject, serviceId);
    logger.info('google.service.disconnected', { requestId: id, serviceId });
    return noStoreJson({ status, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('google.service.disconnect_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
