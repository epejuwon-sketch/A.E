import { getVideoService } from '@/lib/modules/video';
import { assertSameOrigin, noStoreJson, requestId } from '@/lib/platform/http';

import { requireVideoOwner, videoErrorResponse } from '../../../../guard';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface RouteContext {
  params: Promise<{ id: string; attachmentId: string }>;
}

export async function DELETE(request: Request, context: RouteContext) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireVideoOwner();
    const { id: projectId, attachmentId } = await context.params;
    const removed = getVideoService().unlinkAsset(session.subject, projectId, attachmentId);
    if (!removed) {
      return noStoreJson(
        { error: { code: 'not_found', message: 'Linked asset not found.' }, requestId: id },
        { status: 404 },
      );
    }
    return noStoreJson({ deleted: true, projectId, attachmentId, requestId: id });
  } catch (error) {
    return videoErrorResponse(error, id, 'video.assets.unlink');
  }
}
