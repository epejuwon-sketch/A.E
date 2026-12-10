import { getVideoService } from '@/lib/modules/video';
import { videoNarrationUpdateSchema } from '@/lib/modules/video/schema';
import { NotFoundError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';

import { requireVideoOwner, videoErrorResponse } from '../../../../guard';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface RouteContext {
  params: Promise<{ id: string; scriptId: string }>;
}

export async function PATCH(request: Request, context: RouteContext) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireVideoOwner();
    const { id: projectId, scriptId } = await context.params;
    const payload = await readJsonBody(request, videoNarrationUpdateSchema);
    const project = await getVideoService().updateNarration(
      session.subject,
      projectId,
      scriptId,
      payload,
    );
    return noStoreJson({ project, requestId: id });
  } catch (error) {
    return videoErrorResponse(error, id, 'video.narration.update');
  }
}

export async function DELETE(request: Request, context: RouteContext) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireVideoOwner();
    const { id: projectId, scriptId } = await context.params;
    const deleted = getVideoService().deleteNarration(session.subject, projectId, scriptId);
    if (!deleted) throw new NotFoundError('Narration script not found.');
    return noStoreJson({ deleted: true, scriptId, requestId: id });
  } catch (error) {
    return videoErrorResponse(error, id, 'video.narration.delete');
  }
}
