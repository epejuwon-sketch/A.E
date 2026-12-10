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
    const version = new URL(request.url).searchParams.get('version');
    const research = await getResearchService().get(session.subject, researchId);
    if (!research) {
      return noStoreJson(
        { error: { code: 'not_found', message: 'Research not found.' }, requestId: id },
        { status: 404 },
      );
    }
    const report = version
      ? research.reports.find((entry) => entry.version === Number(version))
      : research.latestReport;
    return noStoreJson({
      report: report ?? null,
      versions: research.reports.map((entry) => entry.version),
      requestId: id,
    });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('research.report_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
