import { requireSession } from '@/lib/identity/request-session';
import { getNotificationService } from '@/lib/modules/notifications';
import { notificationSettingsSchema } from '@/lib/modules/jobs/validation';
import { toPublicError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request) {
  const id = requestId(request);
  try {
    const session = await requireSession();
    const settings = await getNotificationService().settings(session.subject);
    return noStoreJson({ settings, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('notifications.settings_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}

export async function PATCH(request: Request) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireSession();
    const payload = await readJsonBody(request, notificationSettingsSchema);
    const settings = await getNotificationService().updateSettings(session.subject, payload);
    return noStoreJson({ settings, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500)
      logger.error('notifications.settings_update_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
