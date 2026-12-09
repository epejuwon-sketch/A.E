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
    const labels = (text('labelIds', 2_000) ?? '')
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean);
    const result = await getPersonalService().searchGmail(session.subject, {
      ...(text('query', 1_000) ? { query: text('query', 1_000) } : {}),
      unread: url.searchParams.get('unread') === 'true',
      starred: url.searchParams.get('starred') === 'true',
      ...(labels.length ? { labelIds: labels.slice(0, 10) } : {}),
      maxResults: Math.min(25, Math.max(1, Number(url.searchParams.get('maxResults') ?? 15) || 15)),
      ...(text('pageToken', 2_000) ? { pageToken: text('pageToken', 2_000) } : {}),
      includeSpamTrash: url.searchParams.get('includeSpamTrash') === 'true',
    });
    return noStoreJson({ result, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
