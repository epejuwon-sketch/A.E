import { getThreeService } from '@/lib/modules/three';
import { noStoreJson, requestId } from '@/lib/platform/http';

import { requireThreeOwnerRead, threeErrorResponse } from '../guard';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request) {
  const id = requestId(request);
  try {
    const session = await requireThreeOwnerRead();
    const status = await getThreeService().status(session.subject);
    return noStoreJson({ status, requestId: id });
  } catch (error) {
    return threeErrorResponse(error, id, 'three.status');
  }
}
