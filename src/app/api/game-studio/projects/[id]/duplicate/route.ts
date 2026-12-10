import { getGameService } from '@/lib/modules/game';
import { assertSameOrigin, noStoreJson, requestId } from '@/lib/platform/http';

import { gameErrorResponse, requireGameOwner } from '../../../guard';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface Params {
  params: Promise<{ id: string }>;
}

export async function POST(request: Request, { params }: Params) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireGameOwner();
    const { id: projectId } = await params;
    const project = await getGameService().duplicateProject(session.subject, projectId);
    return noStoreJson({ project, requestId: id }, { status: 201 });
  } catch (error) {
    return gameErrorResponse(error, id, 'game.projects.duplicate');
  }
}
