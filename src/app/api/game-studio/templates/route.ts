import { GAME_TEMPLATES } from '@/lib/modules/game/presets';
import { noStoreJson, requestId } from '@/lib/platform/http';

import { gameErrorResponse, requireGameOwnerRead } from '../guard';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request) {
  const id = requestId(request);
  try {
    await requireGameOwnerRead();
    return noStoreJson({
      templates: GAME_TEMPLATES.map((template) => ({
        id: template.id,
        name: template.name,
        genre: template.genre,
        dimension: template.dimension,
        description: template.description,
        brief: template.brief,
        accent: template.accent,
      })),
      requestId: id,
    });
  } catch (error) {
    return gameErrorResponse(error, id, 'game.templates');
  }
}
