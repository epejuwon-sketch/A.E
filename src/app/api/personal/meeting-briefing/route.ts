import { requireSession } from '@/lib/identity/request-session';
import { requireGoogleOwner } from '@/lib/modules/google';
import { getPersonalService } from '@/lib/modules/google-personal';
import { toPublicError, ValidationError } from '@/lib/platform/errors';
import { noStoreJson, requestId } from '@/lib/platform/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request) {
  const id = requestId(request);
  try {
    const session = await requireSession();
    requireGoogleOwner(session.subject);
    const url = new URL(request.url);
    const eventId = url.searchParams.get('eventId')?.trim();
    const calendarId = url.searchParams.get('calendarId')?.trim().slice(0, 500);
    if (!eventId || eventId.length > 500) throw new ValidationError('An event id is required.');
    const briefing = await getPersonalService().meetingBriefing(session.subject, {
      eventId,
      ...(calendarId ? { calendarId } : {}),
    });
    return noStoreJson({ briefing, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
