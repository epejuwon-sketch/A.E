import { requireSession } from '@/lib/identity/request-session';
import { getMonitoringService } from '@/lib/modules/research';
import { NotFoundError, toPublicError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

import { updateMonitorSchema } from '../schema';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  const id = requestId(request);
  try {
    const session = await requireSession();
    const { id: monitorId } = await context.params;
    const monitor = await getMonitoringService().get(session.subject, monitorId);
    if (!monitor) throw new NotFoundError('Research monitor not found.');
    return noStoreJson({ monitor, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('research.monitor_get_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireSession();
    const { id: monitorId } = await context.params;
    const payload = await readJsonBody(request, updateMonitorSchema);
    const monitor = await getMonitoringService().update(session.subject, monitorId, payload);
    return noStoreJson({ monitor, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('research.monitor_update_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}

export async function DELETE(request: Request, context: RouteContext) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireSession();
    const { id: monitorId } = await context.params;
    await getMonitoringService().remove(session.subject, monitorId);
    return noStoreJson({ archived: true, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('research.monitor_remove_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
