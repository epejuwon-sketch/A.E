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
    const { id: messageId } = await params;
    if (!messageId || messageId.length > 300) throw new ValidationError('Invalid message id.');
    const message = await getPersonalService().readGmailMessage(session.subject, messageId);
    return noStoreJson({ message, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
