import { getStudioService } from '@/lib/modules/studio';
import { studioProjectUpdateSchema } from '@/lib/modules/studio/schema';
import { NotFoundError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';

import { requireStudioOwner, requireStudioOwnerRead, studioErrorResponse } from '../../guard';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  const id = requestId(request);
  try {
    const session = await requireStudioOwnerRead();
    const { id: projectId } = await context.params;
    const project = getStudioService().projectDetail(session.subject, projectId);
    if (!project) throw new NotFoundError('Studio project not found.');
    return noStoreJson({ project, requestId: id });
  } catch (error) {
    return studioErrorResponse(error, id, 'studio.projects.get');
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireStudioOwner();
    const { id: projectId } = await context.params;
    const payload = await readJsonBody(request, studioProjectUpdateSchema);
    const project = getStudioService().updateProject(session.subject, projectId, payload);
    return noStoreJson({ project, requestId: id });
  } catch (error) {
    return studioErrorResponse(error, id, 'studio.projects.update');
  }
}

export async function DELETE(request: Request, context: RouteContext) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireStudioOwner();
    const { id: projectId } = await context.params;
    const deleted = getStudioService().deleteProject(session.subject, projectId);
    if (!deleted) throw new NotFoundError('Studio project not found.');
    return noStoreJson({ deleted: true, projectId, requestId: id });
  } catch (error) {
    return studioErrorResponse(error, id, 'studio.projects.delete');
  }
}
