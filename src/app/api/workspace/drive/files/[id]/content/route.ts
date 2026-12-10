import { requireSession } from '@/lib/identity/request-session';
import { requireGoogleOwner } from '@/lib/modules/google';
import { getWorkspaceService } from '@/lib/modules/google-workspace';
import { toPublicError, ValidationError } from '@/lib/platform/errors';
import { noStoreJson, requestId } from '@/lib/platform/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const id = requestId(request);
  try {
    const session = await requireSession();
    requireGoogleOwner(session.subject);
    const { id: fileId } = await context.params;
    const content = await getWorkspaceService().getDriveContent(session.subject, fileId);
    const textual =
      content.mimeType.startsWith('text/') ||
      ['application/json', 'application/csv'].includes(content.mimeType.split(';')[0]!);
    if (!textual) {
      throw new ValidationError(
        'This Drive file is binary or unsupported for inline text display. Index supported text sources instead.',
      );
    }
    return noStoreJson({
      name: content.name,
      mimeType: content.mimeType,
      bytes: content.bytes.length,
      text: new TextDecoder().decode(content.bytes),
      requestId: id,
    });
  } catch (error) {
    const { status, body } = toPublicError(error);
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
