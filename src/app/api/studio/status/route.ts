import { getStudioService } from '@/lib/modules/studio';
import { noStoreJson, requestId } from '@/lib/platform/http';

import { requireStudioOwnerRead, studioErrorResponse } from '../guard';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request) {
  const id = requestId(request);
  try {
    const session = await requireStudioOwnerRead();
    const status = getStudioService().status(session.subject);
    return noStoreJson({ status, requestId: id });
  } catch (error) {
    return studioErrorResponse(error, id, 'studio.status');
  }
}
