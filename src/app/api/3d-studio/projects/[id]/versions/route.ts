import { getThreeService } from '@/lib/modules/three';
import { threeVersionSaveSchema } from '@/lib/modules/three/schema';
import { ValidationError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';

import { requireThreeOwner, requireThreeOwnerRead, threeErrorResponse } from '../../../guard';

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
    if (!project) throw new ValidationError('3D project not found.');
    return noStoreJson({ versions: project.versions, requestId: id });
  } catch (error) {
    return threeErrorResponse(error, id, 'three.versions.list');
  }
}

export async function POST(request: Request, { params }: Params) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireThreeOwner();
    const { id: projectId } = await params;
    const payload = await readJsonBody(request, threeVersionSaveSchema);
    const service = getThreeService();
    const project =
      payload.action === 'restore'
        ? await service.restoreVersion(session.subject, projectId, payload.version)
        : await service.saveScene({
            ownerId: session.subject,
            projectId,
            scene: payload.scene,
            expectedVersion: payload.expectedVersion,
            scriptSource: payload.scriptSource,
          });
    return noStoreJson({ project, requestId: id });
  } catch (error) {
    return threeErrorResponse(error, id, 'three.versions.save');
  }
}
