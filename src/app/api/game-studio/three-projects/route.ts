import { getThreeService } from '@/lib/modules/three';
import { noStoreJson, requestId } from '@/lib/platform/http';

import { gameErrorResponse, requireGameOwnerRead } from '../guard';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request) {
  const id = requestId(request);
  try {
    const session = await requireGameOwnerRead();
    const result = getThreeService().listProjects(session.subject, {
      status: 'active',
      sort: 'updated',
      limit: 100,
      offset: 0,
    });
    return noStoreJson({
      projects: result.items.map((project) => ({
        id: project.id,
        name: project.name,
        description: project.description,
        currentVersion: project.currentVersion,
        updatedAt: project.updatedAt,
      })),
      requestId: id,
    });
  } catch (error) {
    return gameErrorResponse(error, id, 'game.three_projects');
  }
}
