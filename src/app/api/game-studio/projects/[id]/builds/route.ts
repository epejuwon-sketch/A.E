import { getGameService } from '@/lib/modules/game';
import { gameBuildCreateSchema } from '@/lib/modules/game/schema';
import { NotFoundError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';

import { gameErrorResponse, requireGameOwner, requireGameOwnerRead } from '../../../guard';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface Params {
  params: Promise<{ id: string }>;
}

export async function GET(request: Request, { params }: Params) {
  const id = requestId(request);
  try {
    const session = await requireGameOwnerRead();
    const { id: projectId } = await params;
    const project = await getGameService().projectDetail(session.subject, projectId);
    if (!project) throw new NotFoundError('Game project not found.');
    return noStoreJson({ builds: project.builds, requestId: id });
  } catch (error) {
    return gameErrorResponse(error, id, 'game.builds.list');
  }
}

export async function POST(request: Request, { params }: Params) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireGameOwner();
    const { id: projectId } = await params;
    const payload = await readJsonBody(request, gameBuildCreateSchema);
    const build = await getGameService().requestBuild(session.subject, projectId, payload);
    return noStoreJson({ build, requestId: id }, { status: 202 });
  } catch (error) {
    return gameErrorResponse(error, id, 'game.builds.create');
  }
}
