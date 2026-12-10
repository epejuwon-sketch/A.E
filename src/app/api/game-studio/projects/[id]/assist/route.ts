import { getGameService } from '@/lib/modules/game';
import { gameAssistSchema } from '@/lib/modules/game/schema';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';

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
    const payload = await readJsonBody(request, gameAssistSchema);
    const result = await getGameService().assist(session.subject, projectId, payload);
    return noStoreJson({ result, requestId: id });
  } catch (error) {
    return gameErrorResponse(error, id, 'game.assist');
  }
}
