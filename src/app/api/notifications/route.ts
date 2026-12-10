import { requireSession } from '@/lib/identity/request-session';
import {
  getNotificationService,
  NOTIFICATION_CATEGORIES,
  NOTIFICATION_PRIORITIES,
  type NotificationCategory,
  type NotificationPriority,
} from '@/lib/modules/notifications';
import { toPublicError } from '@/lib/platform/errors';
import { noStoreJson, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

function category(value: string | null): NotificationCategory | undefined {
  return value && NOTIFICATION_CATEGORIES.includes(value as NotificationCategory)
    ? (value as NotificationCategory)
    : undefined;
}

function priority(value: string | null): NotificationPriority | undefined {
  return value && NOTIFICATION_PRIORITIES.includes(value as NotificationPriority)
    ? (value as NotificationPriority)
    : undefined;
}

export async function GET(request: Request) {
  const id = requestId(request);
  try {
    const session = await requireSession();
    const url = new URL(request.url);
    const statusParam = url.searchParams.get('status');
    const status =
      statusParam === 'unread' || statusParam === 'read' || statusParam === 'archived'
        ? statusParam
        : 'all';
    const result = await getNotificationService().list(session.subject, {
      status,
      category: category(url.searchParams.get('category')),
      priority: priority(url.searchParams.get('priority')),
      query: url.searchParams.get('q') ?? undefined,
      limit: Math.min(100, Math.max(1, Number(url.searchParams.get('limit') ?? 25) || 25)),
      offset: Math.max(0, Number(url.searchParams.get('offset') ?? 0) || 0),
    });
    return noStoreJson({ ...result, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('notifications.list_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
