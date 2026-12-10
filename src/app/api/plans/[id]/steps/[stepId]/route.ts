import { z } from 'zod';

import { requireSession } from '@/lib/identity/request-session';
import { getPlanningService } from '@/lib/modules/planning';
import { toPublicError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface RouteContext {
  params: Promise<{ id: string; stepId: string }>;
}

const updateSchema = z
  .object({
    description: z.string().trim().min(1).max(1_200).optional(),
    optional: z.boolean().optional(),
    removed: z.boolean().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, 'At least one task change is required.');

export async function PATCH(request: Request, context: RouteContext) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireSession();
    const { id: planId, stepId } = await context.params;
    const payload = await readJsonBody(request, updateSchema);
    const plan = await getPlanningService().updateTask(session.subject, planId, stepId, payload);
    logger.info('plan.task_updated', {
      requestId: id,
      planId,
      stepId,
      role: session.role,
    });
    return noStoreJson({ plan, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('plan.task_update_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
