import { z } from 'zod';

import { requireSession } from '@/lib/identity/request-session';
import { getPlanningService } from '@/lib/modules/planning';
import { toPublicError } from '@/lib/platform/errors';
import {
  assertSameOrigin,
  noStoreJson,
  readOptionalJsonBody,
  requestId,
} from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface RouteContext {
  params: Promise<{ id: string }>;
}

const approveSchema = z.object({
  approvalId: z.uuid().optional(),
});

export async function POST(request: Request, context: RouteContext) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireSession();
    const { id: planId } = await context.params;
    const payload = await readOptionalJsonBody(request, approveSchema);
    const plan = await getPlanningService().approvePlan(
      session.subject,
      planId,
      payload?.approvalId ?? null,
    );
    logger.info('plan.approved', { requestId: id, planId, role: session.role });
    return noStoreJson({ plan, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('plan.approve_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
