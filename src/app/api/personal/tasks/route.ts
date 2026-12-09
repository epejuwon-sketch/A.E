import { requireSession } from '@/lib/identity/request-session';
import { requireGoogleOwner } from '@/lib/modules/google';
import { getPersonalService } from '@/lib/modules/google-personal';
import { toPublicError } from '@/lib/platform/errors';
import { noStoreJson, requestId } from '@/lib/platform/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request) {
  const id = requestId(request);
  try {
    const session = await requireSession();
    requireGoogleOwner(session.subject);
    const url = new URL(request.url);
    const text = (name: string, max: number): string | undefined => {
      const value = url.searchParams.get(name)?.trim();
      return value && value.length <= max ? value : undefined;
    };
    const taskListId = text('taskListId', 500);
    if (url.searchParams.get('lists') === 'true' || !taskListId) {
      const lists = await getPersonalService().taskLists(session.subject);
      return noStoreJson({ lists, requestId: id });
    }
    const result = await getPersonalService().tasks(session.subject, {
      taskListId,
      showCompleted: url.searchParams.get('showCompleted') === 'true',
      showHidden: url.searchParams.get('showHidden') === 'true',
      ...(text('dueMin', 64) ? { dueMin: text('dueMin', 64) } : {}),
      ...(text('dueMax', 64) ? { dueMax: text('dueMax', 64) } : {}),
      ...(text('pageToken', 2_000) ? { pageToken: text('pageToken', 2_000) } : {}),
      maxResults: Math.min(
        100,
        Math.max(1, Number(url.searchParams.get('maxResults') ?? 50) || 50),
      ),
    });
    return noStoreJson({ result, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
