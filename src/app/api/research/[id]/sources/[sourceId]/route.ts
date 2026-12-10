import { requireSession } from '@/lib/identity/request-session';
import { getResearchService } from '@/lib/modules/research';
import { toPublicError } from '@/lib/platform/errors';
import { noStoreJson, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface RouteContext {
  params: Promise<{ id: string; sourceId: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  const id = requestId(request);
  try {
    const session = await requireSession();
    const { id: researchId, sourceId } = await context.params;
    const research = await getResearchService().get(session.subject, researchId);
    const source = research?.sources.find((entry) => entry.id === sourceId);
    if (!research || !source) {
      return noStoreJson(
        { error: { code: 'not_found', message: 'Source not found.' }, requestId: id },
        { status: 404 },
      );
    }
    return noStoreJson({ source, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('research.source_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
