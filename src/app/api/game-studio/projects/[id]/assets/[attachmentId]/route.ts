import { getGameService } from '@/lib/modules/game';
import { assertSameOrigin, noStoreJson, requestId } from '@/lib/platform/http';

import { gameErrorResponse, requireGameOwner } from '../../../../guard';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface Params {
  params: Promise<{ id: string; attachmentId: string }>;
}

export async function DELETE(request: Request, { params }: Params) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireGameOwner();
    const { id: projectId, attachmentId } = await params;
    const project = await getGameService().unlinkAsset(session.subject, projectId, attachmentId);
    return noStoreJson({ project, requestId: id });
  } catch (error) {
    return gameErrorResponse(error, id, 'game.assets.unlink');
  }
}
