import { getVideoService } from '@/lib/modules/video';
import { videoProjectUpdateSchema } from '@/lib/modules/video/schema';
import { NotFoundError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';

import { requireVideoOwner, requireVideoOwnerRead, videoErrorResponse } from '../../guard';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  const id = requestId(request);
  try {
    const session = await requireVideoOwnerRead();
    const { id: projectId } = await context.params;
    const project = await getVideoService().projectDetail(session.subject, projectId);
    if (!project) throw new NotFoundError('Video project not found.');
    return noStoreJson({ project, requestId: id });
  } catch (error) {
    return videoErrorResponse(error, id, 'video.projects.get');
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireVideoOwner();
    const { id: projectId } = await context.params;
    const payload = await readJsonBody(request, videoProjectUpdateSchema);
    const project = await getVideoService().updateProject(session.subject, projectId, payload);
    return noStoreJson({ project, requestId: id });
  } catch (error) {
    return videoErrorResponse(error, id, 'video.projects.update');
  }
}

export async function DELETE(request: Request, context: RouteContext) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireVideoOwner();
    const { id: projectId } = await context.params;
    const deleted = getVideoService().deleteProject(session.subject, projectId);
    if (!deleted) throw new NotFoundError('Video project not found.');
    return noStoreJson({ deleted: true, projectId, requestId: id });
  } catch (error) {
    return videoErrorResponse(error, id, 'video.projects.delete');
  }
}
