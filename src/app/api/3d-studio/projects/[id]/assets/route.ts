import { getThreeService } from '@/lib/modules/three';
import { threeAssetLinkSchema } from '@/lib/modules/three/schema';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';

import { requireThreeOwner, threeErrorResponse } from '../../../guard';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface Params {
  params: Promise<{ id: string }>;
}

export async function POST(request: Request, { params }: Params) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireThreeOwner();
    const { id: projectId } = await params;
    const payload = await readJsonBody(request, threeAssetLinkSchema);
    const project = await getThreeService().linkAsset(
      session.subject,
      projectId,
      payload.attachmentId,
      payload.role,
    );
    return noStoreJson({ project, requestId: id }, { status: 201 });
  } catch (error) {
    return threeErrorResponse(error, id, 'three.assets.link');
  }
}
