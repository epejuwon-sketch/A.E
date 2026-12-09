import { z } from 'zod';

import { requireSession } from '@/lib/identity/request-session';
import { getKnowledgeIntelligenceService } from '@/lib/modules/knowledge';
import { NotFoundError, toPublicError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const schema = z.object({ status: z.enum(['open', 'resolved', 'dismissed']) });

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function PATCH(request: Request, context: RouteContext) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireSession();
    const { id: conflictId } = await context.params;
    const payload = await readJsonBody(request, schema);
    const conflict = await getKnowledgeIntelligenceService().updateConflict(
      session.subject,
      conflictId,
      payload.status,
    );
    if (!conflict) throw new NotFoundError('Knowledge conflict not found.');
    return noStoreJson({ conflict, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('knowledge.conflict_update_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
