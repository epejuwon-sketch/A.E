import { getOwnerService, requireOwnerSession } from '@/lib/modules/account';
import { requireSession } from '@/lib/identity/request-session';
import { toPublicError } from '@/lib/platform/errors';
import { noStoreJson, requestId } from '@/lib/platform/http';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const id = requestId(request);
  try {
    const session = await requireSession();
    requireOwnerSession(session);
    return noStoreJson({
      sessions: await getOwnerService().sessions(session.sessionId),
      requestId: id,
    });
  } catch (error) {
    const { status, body } = toPublicError(error);
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
