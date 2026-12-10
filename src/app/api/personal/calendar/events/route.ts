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
    const result = await getPersonalService().listEvents(session.subject, {
      ...(text('calendarId', 500) ? { calendarId: text('calendarId', 500) } : {}),
      ...(text('timeMin', 64) ? { timeMin: text('timeMin', 64) } : {}),
      ...(text('timeMax', 64) ? { timeMax: text('timeMax', 64) } : {}),
      ...(text('query', 500) ? { query: text('query', 500) } : {}),
      ...(text('timeZone', 100) ? { timeZone: text('timeZone', 100) } : {}),
      ...(text('pageToken', 2_000) ? { pageToken: text('pageToken', 2_000) } : {}),
      maxResults: Math.min(
        100,
        Math.max(1, Number(url.searchParams.get('maxResults') ?? 25) || 25),
      ),
    });
    return noStoreJson({ result, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
