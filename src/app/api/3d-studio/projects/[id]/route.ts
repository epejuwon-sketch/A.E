import { getThreeService } from '@/lib/modules/three';
import { threeProjectUpdateSchema } from '@/lib/modules/three/schema';
import { noStoreJson, readJsonBody, requestId, assertSameOrigin } from '@/lib/platform/http';

import { requireThreeOwner, requireThreeOwnerRead, threeErrorResponse } from '../../guard';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface Params {
  params: Promise<{ id: string }>;
}

export async function GET(request: Request, { params }: Params) {
  const id = requestId(request);
  try {
    const session = await requireThreeOwnerRead();
    const { id: projectId } = await params;
    const project = await getThreeService().projectDetail(session.subject, projectId);
    if (!project)
      return noStoreJson({ error: { message: '3D project not found.' } }, { status: 404 });
    return noStoreJson({ project, requestId: id });
  } catch (error) {
    return threeErrorResponse(error, id, 'three.projects.read');
  }
}

export async function PATCH(request: Request, { params }: Params) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireThreeOwner();
    const { id: projectId } = await params;
    const payload = await readJsonBody(request, threeProjectUpdateSchema);
    const project = await getThreeService().updateProject(session.subject, projectId, payload);
    return noStoreJson({ project, requestId: id });
  } catch (error) {
    return threeErrorResponse(error, id, 'three.projects.update');
  }
}

export async function DELETE(request: Request, { params }: Params) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireThreeOwner();
    const { id: projectId } = await params;
    const deleted = getThreeService().deleteProject(session.subject, projectId);
    return noStoreJson({ deleted, requestId: id });
  } catch (error) {
    return threeErrorResponse(error, id, 'three.projects.delete');
  }
}
