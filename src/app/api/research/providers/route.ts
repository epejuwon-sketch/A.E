import { requireSession } from '@/lib/identity/request-session';
import { getResearchService } from '@/lib/modules/research';
import { toPublicError } from '@/lib/platform/errors';
import { noStoreJson, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request) {
  const id = requestId(request);
  try {
    await requireSession();
    const provider = await getResearchService().providerStatus();
    return noStoreJson({ provider, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('research.provider_status_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
