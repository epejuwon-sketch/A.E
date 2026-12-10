import { getGameService } from '@/lib/modules/game';
import { gameProjectUpdateSchema } from '@/lib/modules/game/schema';
import { NotFoundError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';

import { gameErrorResponse, requireGameOwner, requireGameOwnerRead } from '../../guard';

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
    return noStoreJson({ project, requestId: id });
  } catch (error) {
    return gameErrorResponse(error, id, 'game.projects.read');
  }
}

export async function PATCH(request: Request, { params }: Params) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireGameOwner();
    const { id: projectId } = await params;
    const payload = await readJsonBody(request, gameProjectUpdateSchema);
    const project = await getGameService().updateProject(session.subject, projectId, payload);
    return noStoreJson({ project, requestId: id });
  } catch (error) {
    return gameErrorResponse(error, id, 'game.projects.update');
  }
}

export async function DELETE(request: Request, { params }: Params) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireGameOwner();
    const { id: projectId } = await params;
    const archived = getGameService().archiveProject(session.subject, projectId);
    if (!archived) throw new NotFoundError('Game project not found.');
    return noStoreJson({ archived: true, requestId: id });
  } catch (error) {
    return gameErrorResponse(error, id, 'game.projects.archive');
  }
}
