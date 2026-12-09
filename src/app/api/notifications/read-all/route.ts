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
    const updated = await getNotificationService().markAllRead(session.subject);
    return noStoreJson({ updated, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('notifications.read_all_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
