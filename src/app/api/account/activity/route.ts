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
    const url = new URL(request.url);
    const limit = Math.min(100, Math.max(1, Number(url.searchParams.get('limit') ?? '50') || 50));
    return noStoreJson({
      events: await getOwnerService().activity(limit),
      requestId: id,
    });
  } catch (error) {
    const { status, body } = toPublicError(error);
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
