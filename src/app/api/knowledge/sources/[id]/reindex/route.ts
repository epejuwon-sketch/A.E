import { requireSession } from '@/lib/identity/request-session';
import { getDocumentRepository } from '@/lib/modules/documents';
import { getDriveService } from '@/lib/modules/google-drive';
import { NotFoundError, toPublicError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function POST(request: Request, context: RouteContext) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireSession();
    const { id: documentId } = await context.params;
    const document = await getDocumentRepository().get(session.subject, documentId);
    if (!document || document.deletedAt) throw new NotFoundError('Knowledge source not found.');
    if (document.sourceType !== 'drive') {
      return noStoreJson(
        {
          error: {
            code: 'reindex_unsupported',
            message:
              'Uploaded documents do not retain a local copy of the original file. Delete and re-upload to reindex it.',
          },
          requestId: id,
        },
        { status: 409 },
      );
    }
    const result = await getDriveService().indexFile(session.subject, document.sourceId);
    return noStoreJson({ ...result, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('knowledge.source_reindex_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
