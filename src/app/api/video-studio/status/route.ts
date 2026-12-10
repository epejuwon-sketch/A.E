import { getVideoService } from '@/lib/modules/video';
import { noStoreJson, requestId } from '@/lib/platform/http';

import { requireVideoOwnerRead, videoErrorResponse } from '../guard';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request) {
  const id = requestId(request);
  try {
    const session = await requireVideoOwnerRead();
    const status = await getVideoService().status(session.subject);
    return noStoreJson({ status, requestId: id });
  } catch (error) {
    return videoErrorResponse(error, id, 'video.status');
  }
}
