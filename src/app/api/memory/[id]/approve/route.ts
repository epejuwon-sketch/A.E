import { requireSession } from '@/lib/identity/request-session';
import { getMemoryService } from '@/lib/modules/memory';
import { NotFoundError, toPublicError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function POST(request: Request, context: RouteContext) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireSession();
    const { id: memoryId } = await context.params;
    const memory = await getMemoryService().update(session.subject, memoryId, {
      approvalState: 'approved',
      reason: 'Owner approved proposal',
    });
    if (!memory) throw new NotFoundError('Memory proposal not found.');
    return noStoreJson({ memory, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('memory.approve_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
