import { requireSession } from '@/lib/identity/request-session';
import { getProjectService } from '@/lib/modules/development/projects/service';
import { toPublicError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string; reportId: string }> },
) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireSession();
    const { id: workspaceId, reportId } = await context.params;
    const report = await getProjectService().analyse(session.subject, workspaceId, reportId);
    return noStoreJson({ report, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('development.debug_analyse_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
