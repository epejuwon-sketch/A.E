import { getThreeService } from '@/lib/modules/three';
import { assertSameOrigin, noStoreJson, requestId } from '@/lib/platform/http';

import { requireThreeOwner, threeErrorResponse } from '../../../../guard';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface Params {
  params: Promise<{ id: string; attachmentId: string }>;
}

export async function DELETE(request: Request, { params }: Params) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireThreeOwner();
    const { id: projectId, attachmentId } = await params;
    const project = await getThreeService().unlinkAsset(session.subject, projectId, attachmentId);
    return noStoreJson({ project, requestId: id });
  } catch (error) {
    return threeErrorResponse(error, id, 'three.assets.unlink');
  }
}
