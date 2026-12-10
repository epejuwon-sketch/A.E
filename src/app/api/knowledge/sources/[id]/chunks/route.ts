import { requireSession } from '@/lib/identity/request-session';
import { getDocumentRepository } from '@/lib/modules/documents';
import { NotFoundError, toPublicError } from '@/lib/platform/errors';
import { noStoreJson, requestId } from '@/lib/platform/http';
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
    const repository = getDocumentRepository();
    const document = await repository.get(session.subject, documentId);
    if (!document || document.deletedAt) throw new NotFoundError('Knowledge source not found.');
    const chunks = await repository.listChunks(session.subject, { documentId, limit: 500 });
    return noStoreJson({
      document,
      chunks: chunks.map((entry) => entry.chunk),
      requestId: id,
    });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('knowledge.chunks_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
