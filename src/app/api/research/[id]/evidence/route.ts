import { requireSession } from '@/lib/identity/request-session';
import { getResearchService } from '@/lib/modules/research';
import { toPublicError } from '@/lib/platform/errors';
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
    const { id: researchId } = await context.params;
    const research = await getResearchService().get(session.subject, researchId);
    if (!research) {
      return noStoreJson(
        { error: { code: 'not_found', message: 'Research not found.' }, requestId: id },
        { status: 404 },
      );
    }
    return noStoreJson({
      evidence: research.evidence,
      findings: research.findings,
      citations: research.citations,
      requestId: id,
    });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('research.evidence_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
