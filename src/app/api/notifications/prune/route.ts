import { requireSession } from '@/lib/identity/request-session';
import { getNotificationService } from '@/lib/modules/notifications';
import { toPublicError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(request: Request) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireSession();
    const removed = await getNotificationService().prune(session.subject);
    return noStoreJson({ removed, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('notifications.prune_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
