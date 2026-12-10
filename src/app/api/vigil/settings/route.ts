import { getVigilService } from '@/lib/modules/vigil';
import { vigilSettingsUpdateSchema } from '@/lib/modules/vigil/validation';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';

import { enforceVigilRateLimit, requireVigilOwner, vigilErrorResponse } from '../guard';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request) {
  const id = requestId(request);
  try {
    enforceVigilRateLimit(request);
    const session = await requireVigilOwner();
    const settings = await getVigilService().settings(session.subject);
    return noStoreJson({ settings, requestId: id });
  } catch (error) {
    return vigilErrorResponse(error, id, '/api/vigil/settings');
  }
}

export async function PATCH(request: Request) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    enforceVigilRateLimit(request);
    const session = await requireVigilOwner();
    const payload = await readJsonBody(request, vigilSettingsUpdateSchema);
    const settings = await getVigilService().updateSettings(session.subject, payload);
    return noStoreJson({ settings, requestId: id });
  } catch (error) {
    return vigilErrorResponse(error, id, '/api/vigil/settings');
  }
}
