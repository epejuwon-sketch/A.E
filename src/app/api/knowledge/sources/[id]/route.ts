import { requireSession } from '@/lib/identity/request-session';
import { getDocumentRepository } from '@/lib/modules/documents';
import { NotFoundError, toPublicError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  const id = requestId(request);
  try {
    const session = await requireSession();
    const { id: documentId } = await context.params;
    const document = await getDocumentRepository().get(session.subject, documentId);
    if (!document || document.deletedAt) throw new NotFoundError('Knowledge source not found.');
    return noStoreJson({ document, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('knowledge.source_read_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}

export async function DELETE(request: Request, context: RouteContext) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireSession();
    const { id: documentId } = await context.params;
    const removed = await getDocumentRepository().removeLocalIndex(session.subject, documentId);
    if (!removed) throw new NotFoundError('Knowledge source not found.');
    return noStoreJson({
      removed: true,
      detail:
        'The local index was deleted. The original document was not deleted from Google Drive or its source.',
      requestId: id,
    });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('knowledge.source_delete_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
