import { requireSession } from '@/lib/identity/request-session';
import { getMonitoringService } from '@/lib/modules/research';
import { toPublicError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function POST(request: Request, context: RouteContext) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireSession();
    const { id: monitorId } = await context.params;
    const result = await getMonitoringService().run(session.subject, monitorId, {
      trigger: 'manual',
    });
    return noStoreJson({ ...result, requestId: id }, { status: 202 });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('research.monitor_run_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
