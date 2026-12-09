import { requireSession } from '@/lib/identity/request-session';
import { getKnowledgeIntelligenceService } from '@/lib/modules/knowledge';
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
    const { id: entityId } = await context.params;
    const entity = await getKnowledgeIntelligenceService().entity(session.subject, entityId);
    if (!entity) throw new NotFoundError('Knowledge entity not found.');
    return noStoreJson({ entity, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('knowledge.entity_read_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
