import { requireSession } from '@/lib/identity/request-session';
import { getDefaultProvider } from '@/lib/modules/intelligence';
import { toPublicError } from '@/lib/platform/errors';
import { noStoreJson, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request) {
  const id = requestId(request);

  try {
    await requireSession();
    const status = await getDefaultProvider().status();
    return noStoreJson({ status, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('intelligence.status_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
