import { getMultimodalService } from '@/lib/modules/multimodal';
import { noStoreJson, requestId } from '@/lib/platform/http';

import { multimodalErrorResponse, requireMultimodalOwnerRead } from '../guard';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request) {
  const id = requestId(request);
  try {
    const session = await requireMultimodalOwnerRead();
    const status = await getMultimodalService().status(session.subject);
    return noStoreJson({ status, requestId: id });
  } catch (error) {
    return multimodalErrorResponse(error, id, 'multimodal.status');
  }
}
