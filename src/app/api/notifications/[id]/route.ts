import { requireSession } from '@/lib/identity/request-session';
import { getNotificationService } from '@/lib/modules/notifications';
import { notificationActionSchema } from '@/lib/modules/jobs/validation';
import { NotFoundError, toPublicError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireSession();
    const { id: notificationId } = await context.params;
    const payload = await readJsonBody(request, notificationActionSchema);
    const service = getNotificationService();
    const notification =
      payload.action === 'read'
        ? await service.markRead(session.subject, notificationId)
        : payload.action === 'unread'
          ? await service.markUnread(session.subject, notificationId)
          : payload.action === 'archive'
            ? await service.archive(session.subject, notificationId, true)
            : await service.archive(session.subject, notificationId, false);
    if (!notification) throw new NotFoundError('Notification not found.');
    return noStoreJson({ notification, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('notifications.action_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
