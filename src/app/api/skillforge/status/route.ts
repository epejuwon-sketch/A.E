import { requireSession } from '@/lib/identity/request-session';
import { getOwnerService, requireOwnerSession } from '@/lib/modules/account';
import { getSkillforgeService } from '@/lib/modules/skillforge';
import { toPublicError } from '@/lib/platform/errors';
import { noStoreJson, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request) {
  const id = requestId(request);
  try {
    const session = await requireSession();
    requireOwnerSession(session);
    await getOwnerService().ensureProfile();
    const status = await getSkillforgeService().status(session.subject);
    return noStoreJson({ status, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('skillforge.status_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
