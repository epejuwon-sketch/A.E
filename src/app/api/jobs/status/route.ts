import { requireSession } from '@/lib/identity/request-session';
import { getBackgroundRuntimeStatus, getJobService } from '@/lib/modules/jobs';
import { toPublicError } from '@/lib/platform/errors';
import { noStoreJson, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request) {
  const id = requestId(request);
  try {
    const session = await requireSession();
    const status = await getJobService().status(session.subject);
    return noStoreJson({ status, runtime: getBackgroundRuntimeStatus(), requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('jobs.status_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
