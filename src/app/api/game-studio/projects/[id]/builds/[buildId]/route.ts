import { getGameService } from '@/lib/modules/game';
import { NotFoundError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, requestId } from '@/lib/platform/http';

import { gameErrorResponse, requireGameOwner, requireGameOwnerRead } from '../../../../guard';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface Params {
  params: Promise<{ id: string; buildId: string }>;
}

export async function GET(request: Request, { params }: Params) {
  const id = requestId(request);
  try {
    const session = await requireGameOwnerRead();
    const { id: projectId, buildId } = await params;
    const project = await getGameService().projectDetail(session.subject, projectId);
    const build = project?.builds.find((entry) => entry.id === buildId);
    if (!build) throw new NotFoundError('Game build not found.');
    return noStoreJson({ build, requestId: id });
  } catch (error) {
    return gameErrorResponse(error, id, 'game.builds.read');
  }
}

export async function DELETE(request: Request, { params }: Params) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireGameOwner();
    const { id: projectId, buildId } = await params;
    const build = await getGameService().cancelBuild(session.subject, projectId, buildId);
    return noStoreJson({ build, requestId: id });
  } catch (error) {
    return gameErrorResponse(error, id, 'game.builds.cancel');
  }
}
