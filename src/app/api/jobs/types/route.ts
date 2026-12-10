import { requireSession } from '@/lib/identity/request-session';
import { listRegisteredJobTypes } from '@/lib/modules/jobs';
import { toPublicError } from '@/lib/platform/errors';
import { noStoreJson, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request) {
  const id = requestId(request);
  try {
    await requireSession();
    return noStoreJson({ types: listRegisteredJobTypes(), requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('jobs.types_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
