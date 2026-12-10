import { getGameService } from '@/lib/modules/game';
import { noStoreJson, requestId } from '@/lib/platform/http';

import { gameErrorResponse, requireGameOwnerRead } from '../../../guard';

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
    const runtimeProject = await getGameService().runtime(session.subject, projectId);
    return noStoreJson({ runtime: runtimeProject, requestId: id });
  } catch (error) {
    return gameErrorResponse(error, id, 'game.runtime');
  }
}
