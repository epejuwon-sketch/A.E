import { requireSession } from '@/lib/identity/request-session';
import { getDependencyInstaller } from '@/lib/modules/development/dependencies/installer';
import { getProjectService } from '@/lib/modules/development/projects/service';
import { toPublicError } from '@/lib/platform/errors';
import { noStoreJson, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request) {
  const id = requestId(request);
  try {
    await requireSession();
    const [installer] = await Promise.all([getDependencyInstaller().status()]);
    return noStoreJson({ ...getProjectService().catalogue(), installer, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('development.frameworks_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
