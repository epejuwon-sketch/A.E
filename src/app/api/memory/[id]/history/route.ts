import { requireSession } from '@/lib/identity/request-session';
import { getMemoryRepository, getMemoryService } from '@/lib/modules/memory';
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
    const { id: memoryId } = await context.params;
    const service = getMemoryService();
    const memory = await getMemoryRepository().get(session.subject, memoryId);
    if (!memory || memory.deletedAt) throw new NotFoundError('Memory not found.');
    const [revisions, conflicts] = await Promise.all([
      service.revisions(session.subject, memoryId),
      service.conflicts(session.subject, memoryId),
    ]);
    return noStoreJson({ memory, revisions, conflicts, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('memory.history_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
