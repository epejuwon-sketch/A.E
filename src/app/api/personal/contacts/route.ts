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
    const query = url.searchParams.get('query')?.trim().slice(0, 500);
    const pageToken = url.searchParams.get('pageToken')?.trim().slice(0, 2_000);
    const result = await getPersonalService().searchContacts(session.subject, {
      ...(query ? { query } : {}),
      ...(pageToken ? { pageToken } : {}),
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
