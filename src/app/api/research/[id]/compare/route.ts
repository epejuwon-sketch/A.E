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
    const url = new URL(request.url);
    const from = url.searchParams.get('from');
    const to = url.searchParams.get('to');
    const parseVersion = (value: string | null): number | undefined => {
      if (!value) return undefined;
      const parsed = Number(value);
      return Number.isInteger(parsed) ? parsed : Number.NaN;
    };
    const comparison = await getResearchService().compareVersions(
      session.subject,
      researchId,
      parseVersion(from),
      parseVersion(to),
    );
    return noStoreJson({ comparison, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('research.compare_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
