import { requireSession } from '@/lib/identity/request-session';
import { getNotificationService } from '@/lib/modules/notifications';
import { deliveryAckSchema } from '@/lib/modules/jobs/validation';
import { NotFoundError, toPublicError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireSession();
    const { id: notificationId } = await context.params;
    const payload = await readJsonBody(request, deliveryAckSchema);
    const delivery = await getNotificationService().acknowledgeDelivery(
      session.subject,
      notificationId,
      payload.channel,
      payload.status,
      payload.detail ?? null,
    );
    if (!delivery) throw new NotFoundError('Notification delivery not found.');
    return noStoreJson({ delivery, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('notifications.delivery_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
