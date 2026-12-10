import { z } from 'zod';

import { requireSession } from '@/lib/identity/request-session';
import { getKnowledgeIntelligenceService } from '@/lib/modules/knowledge';
import { NotFoundError, toPublicError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const schema = z.object({ alias: z.string().trim().min(2).max(160) });

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function POST(request: Request, context: RouteContext) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireSession();
    const { id: entityId } = await context.params;
    const payload = await readJsonBody(request, schema);
    const entity = await getKnowledgeIntelligenceService().entity(session.subject, entityId);
    if (!entity) throw new NotFoundError('Knowledge entity not found.');
    const added = await getKnowledgeIntelligenceService().addAlias(
      session.subject,
      entityId,
      payload.alias,
    );
    return noStoreJson({ added, entityId, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('knowledge.entity_alias_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
