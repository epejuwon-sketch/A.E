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
    const maxResults = Math.min(
      25,
      Math.max(1, Number(url.searchParams.get('maxResults') ?? 10) || 10),
    );
    const pageToken = url.searchParams.get('pageToken')?.trim();
    const result = await getPersonalService().listGmailDrafts(
      session.subject,
      pageToken && pageToken.length <= 2_000 ? pageToken : undefined,
    );
    return noStoreJson({
      result: { ...result, drafts: result.drafts.slice(0, maxResults) },
      requestId: id,
    });
  } catch (error) {
    const { status, body } = toPublicError(error);
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
