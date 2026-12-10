import { z } from 'zod';

import { requireSession } from '@/lib/identity/request-session';
import { getConversationRepository } from '@/lib/modules/conversation';
import {
  assertPlanningRateLimit,
  getPlanningService,
  PLAN_STATUSES,
  type PlanStatus,
} from '@/lib/modules/planning';
import { NotFoundError, toPublicError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const createSchema = z.object({
  request: z.string().trim().min(1).max(8_000),
  conversationId: z.uuid().nullable().optional(),
  sourceMessageId: z.string().trim().min(1).max(128).nullable().optional(),
  idempotencyKey: z.string().trim().min(8).max(128).nullable().optional(),
  replanOf: z.uuid().nullable().optional(),
});

function parseStatus(value: string | null): PlanStatus | undefined {
  if (!value) return undefined;
  return PLAN_STATUSES.includes(value as PlanStatus) ? (value as PlanStatus) : undefined;
}

export async function GET(request: Request) {
  const id = requestId(request);
  try {
    const session = await requireSession();
    const url = new URL(request.url);
    const conversationId = url.searchParams.get('conversationId');
    const status = parseStatus(url.searchParams.get('status'));
    const limit = Math.min(50, Math.max(1, Number(url.searchParams.get('limit') ?? 20) || 20));
    const result = await getPlanningService().listPlans(session.subject, {
      conversationId,
      status,
      limit,
    });
    return noStoreJson({ ...result, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('plans.list_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}

export async function POST(request: Request) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireSession();
    assertPlanningRateLimit(session.subject);
    const payload = await readJsonBody(request, createSchema);

    if (payload.conversationId) {
      const conversation = await getConversationRepository().get(
        session.subject,
        payload.conversationId,
      );
      if (!conversation) throw new NotFoundError('Conversation not found.');
    }

    const result = await getPlanningService().createPlan(session.subject, {
      request: payload.request,
      conversationId: payload.conversationId ?? null,
      sourceMessageId: payload.sourceMessageId ?? null,
      idempotencyKey: payload.idempotencyKey ?? null,
      replanOf: payload.replanOf ?? null,
    });

    logger.info('planning.request_processed', {
      requestId: id,
      planId: result.plan?.id ?? null,
      requiresPlan: result.requiresPlan,
      blocked: result.planningBlocked?.code ?? null,
      taskCount: result.plan?.tasks.length ?? 0,
    });

    return noStoreJson({ ...result, requestId: id }, { status: result.plan ? 201 : 200 });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('planning.request_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
