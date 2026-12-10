import { requireSession } from '@/lib/identity/request-session';
import { requireGoogleOwner } from '@/lib/modules/google';
import { getPersonalService } from '@/lib/modules/google-personal';
import { toPublicError, ValidationError } from '@/lib/platform/errors';
import { noStoreJson, requestId } from '@/lib/platform/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = requestId(request);
  try {
    const session = await requireSession();
    requireGoogleOwner(session.subject);
    const { id: eventId } = await params;
    if (!eventId || eventId.length > 500) throw new ValidationError('Invalid event id.');
    const url = new URL(request.url);
    const calendarId = url.searchParams.get('calendarId')?.trim() || 'primary';
    const event = await getPersonalService().getEvent(session.subject, eventId, calendarId);
    return noStoreJson({ event, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
