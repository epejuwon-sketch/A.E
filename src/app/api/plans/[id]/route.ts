import { requireSession } from '@/lib/identity/request-session';
import { getPlanningService } from '@/lib/modules/planning';
import { NotFoundError, toPublicError } from '@/lib/platform/errors';
import { noStoreJson, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  const id = requestId(request);
  try {
    const session = await requireSession();
    const { id: planId } = await context.params;
    const plan = await getPlanningService().getPlan(session.subject, planId);
    if (!plan) throw new NotFoundError('Plan not found.');
    return noStoreJson({ plan, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('plan.read_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
