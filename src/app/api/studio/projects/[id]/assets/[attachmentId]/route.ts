import { getStudioService } from '@/lib/modules/studio';
import { NotFoundError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, requestId } from '@/lib/platform/http';

import { requireStudioOwner, studioErrorResponse } from '../../../../guard';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface RouteContext {
  params: Promise<{ id: string; attachmentId: string }>;
}

export async function DELETE(request: Request, context: RouteContext) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireStudioOwner();
    const { id: projectId, attachmentId } = await context.params;
    const removed = getStudioService().unlinkProjectAsset(session.subject, projectId, attachmentId);
    if (!removed) throw new NotFoundError('Linked asset not found.');
    return noStoreJson({ removed: true, requestId: id });
  } catch (error) {
    return studioErrorResponse(error, id, 'studio.assets.unlink');
  }
}
