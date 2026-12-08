import { z } from 'zod';

import { requireSession } from '@/lib/identity/request-session';
import { getPlanningService } from '@/lib/modules/planning';
import { toPublicError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface RouteContext {
  params: Promise<{ id: string; approvalId: string }>;
}

const decisionSchema = z.object({
  decision: z.enum(['approved', 'rejected']),
});

export async function POST(request: Request, context: RouteContext) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireSession();
    const { id: planId, approvalId } = await context.params;
    const payload = await readJsonBody(request, decisionSchema);
    const plan = await getPlanningService().decideTaskApproval(
      session.subject,
      planId,
      approvalId,
      payload.decision,
    );
    logger.info('plan.task_approval_decided', {
      requestId: id,
      planId,
      approvalId,
      decision: payload.decision,
      role: session.role,
    });
    return noStoreJson({ plan, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('plan.task_approval_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
