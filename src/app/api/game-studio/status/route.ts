import { getGameService } from '@/lib/modules/game';
import { noStoreJson, requestId } from '@/lib/platform/http';

import { gameErrorResponse, requireGameOwnerRead } from '../guard';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request) {
  const id = requestId(request);
  try {
    const session = await requireGameOwnerRead();
    const status = await getGameService().status(session.subject);
    return noStoreJson({ status, requestId: id });
  } catch (error) {
    return gameErrorResponse(error, id, 'game.status');
  }
}
