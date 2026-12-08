import { z } from 'zod';

import { requireSession } from '@/lib/identity/request-session';
import { getExecutionGateway } from '@/lib/modules/planning';
import { toPublicError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 300;

interface RouteContext {
  params: Promise<{ id: string; taskId: string }>;
}

const executeSchema = z.object({
  idempotencyKey: z.string().min(8).max(128),
  approvalId: z.uuid().nullable().optional(),
  workspaceId: z.uuid().nullable().optional(),
  input: z.record(z.string(), z.unknown()).optional(),
});

export async function POST(request: Request, context: RouteContext) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireSession();
    const { id: planId, taskId } = await context.params;
    const payload = await readJsonBody(request, executeSchema);
    const result = await getExecutionGateway().execute(session.subject, planId, taskId, {
      idempotencyKey: payload.idempotencyKey,
      approvalId: payload.approvalId ?? null,
      input: {
        ...payload.input,
        ...(payload.workspaceId ? { workspaceId: payload.workspaceId } : {}),
      },
    });
    logger.info('plan.task.executed', {
      requestId: id,
      planId,
      taskId,
      status: result.status,
    });
    return noStoreJson({ result, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('plan.task.execute_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
