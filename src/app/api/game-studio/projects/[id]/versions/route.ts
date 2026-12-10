import { getGameService } from '@/lib/modules/game';
import { gameVersionSaveSchema } from '@/lib/modules/game/schema';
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
    if (!project) throw new Error('Game project not found.');
    return noStoreJson({ versions: project.versions, requestId: id });
  } catch (error) {
    return gameErrorResponse(error, id, 'game.versions.list');
  }
}

export async function POST(request: Request, { params }: Params) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireGameOwner();
    const { id: projectId } = await params;
    const payload = await readJsonBody(request, gameVersionSaveSchema);
    const project = await getGameService().saveVersion(session.subject, projectId, payload);
    return noStoreJson({ project, requestId: id });
  } catch (error) {
    return gameErrorResponse(error, id, 'game.versions.save');
  }
}
