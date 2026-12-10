import { requireSession } from '@/lib/identity/request-session';
import { requireGoogleOwner } from '@/lib/modules/google';
import { getPersonalService } from '@/lib/modules/google-personal';
import { toPublicError, ValidationError } from '@/lib/platform/errors';
import { noStoreJson, requestId } from '@/lib/platform/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(
  request: Request,
  { params }: { params: Promise<{ messageId: string; attachmentId: string }> },
) {
  const id = requestId(request);
  try {
    const session = await requireSession();
    requireGoogleOwner(session.subject);
    const { messageId, attachmentId } = await params;
    if (!messageId || messageId.length > 300) throw new ValidationError('Invalid message id.');
    if (!attachmentId || attachmentId.length > 1_000) {
      throw new ValidationError('Invalid attachment id.');
    }
    const attachment = await getPersonalService().downloadGmailAttachment(
      session.subject,
      messageId,
      attachmentId,
    );
    return noStoreJson({ attachment, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
