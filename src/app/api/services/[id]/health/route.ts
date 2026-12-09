import { requireSession } from '@/lib/identity/request-session';
import { getServiceManager } from '@/lib/modules/development/services/manager';
import { toPublicError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireSession();
    const { id: serviceId } = await context.params;
    const result = await getServiceManager().health(session.subject, serviceId);
    return noStoreJson({ ...result, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('development.service_health_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
