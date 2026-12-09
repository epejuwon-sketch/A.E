import { requireSession } from '@/lib/identity/request-session';
import { getServiceManager } from '@/lib/modules/development/services/manager';
import { toPublicError } from '@/lib/platform/errors';
import { noStoreJson, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const id = requestId(request);
  try {
    const session = await requireSession();
    const { id: serviceId } = await context.params;
    const service = await getServiceManager().get(session.subject, serviceId);
    if (!service) {
      return noStoreJson(
        { error: { code: 'not_found', message: 'Service not found.' }, requestId: id },
        { status: 404 },
      );
    }
    return noStoreJson({ service, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('development.service_get_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
