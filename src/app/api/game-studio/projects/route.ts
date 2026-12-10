import { z } from 'zod';

import { getGameService } from '@/lib/modules/game';
import { GAME_GENRES } from '@/lib/modules/game/types';
import { gameProjectCreateSchema } from '@/lib/modules/game/schema';
import { ValidationError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';

import { gameErrorResponse, requireGameOwner, requireGameOwnerRead } from '../guard';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const listSchema = z.object({
  query: z.string().trim().max(120).optional(),
  status: z.enum(['active', 'archived', 'all']).optional(),
  genre: z.enum(GAME_GENRES).optional(),
  sort: z.enum(['updated', 'created', 'name']).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  offset: z.coerce.number().int().min(0).optional(),
});

export async function GET(request: Request) {
  const id = requestId(request);
  try {
    const session = await requireGameOwnerRead();
    const url = new URL(request.url);
    const raw = Object.fromEntries(
      [...url.searchParams.entries()].filter(([, value]) => value.trim().length > 0),
    );
    const parsed = listSchema.safeParse(raw);
    if (!parsed.success) throw new ValidationError('The game project query is invalid.');
    return noStoreJson({
      ...getGameService().listProjects(session.subject, parsed.data),
      requestId: id,
    });
  } catch (error) {
    return gameErrorResponse(error, id, 'game.projects.list');
  }
}

export async function POST(request: Request) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireGameOwner();
    const payload = await readJsonBody(request, gameProjectCreateSchema);
    const project = await getGameService().createProject(session.subject, payload);
    return noStoreJson({ project, requestId: id }, { status: 201 });
  } catch (error) {
    return gameErrorResponse(error, id, 'game.projects.create');
  }
}
