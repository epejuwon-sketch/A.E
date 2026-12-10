import { requireSession } from '@/lib/identity/request-session';
import { getPlanningService } from '@/lib/modules/planning';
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
    const { id: planId } = await context.params;
    const plan = await getPlanningService().cancelPlan(session.subject, planId);
    logger.info('plan.cancelled', { requestId: id, planId, role: session.role });
    return noStoreJson({ plan, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('plan.cancel_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
