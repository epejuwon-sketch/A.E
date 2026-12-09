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
    const timeZone = url.searchParams.get('timeZone')?.trim().slice(0, 100);
    const briefing = await getPersonalService().dailyBriefing(session.subject, {
      ...(timeZone ? { timeZone } : {}),
    });
    return noStoreJson({ briefing, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
