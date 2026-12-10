import { getVigilService } from '@/lib/modules/vigil';
import { noStoreJson, requestId } from '@/lib/platform/http';

import { enforceVigilRateLimit, requireVigilOwner, vigilErrorResponse } from '../guard';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request) {
  const id = requestId(request);
  try {
    enforceVigilRateLimit(request);
    const session = await requireVigilOwner();
    const dashboard = await getVigilService().dashboard(session.subject, session.sessionId);
    return noStoreJson({ ...dashboard, requestId: id });
  } catch (error) {
    return vigilErrorResponse(error, id, '/api/vigil/status');
  }
}
