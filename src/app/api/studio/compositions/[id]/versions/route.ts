import { getStudioService } from '@/lib/modules/studio';
import { studioRestoreSchema } from '@/lib/modules/studio/schema';
import { NotFoundError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';

import { requireStudioOwner, requireStudioOwnerRead, studioErrorResponse } from '../../../guard';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  const id = requestId(request);
  try {
    const session = await requireStudioOwnerRead();
    const { id: compositionId } = await context.params;
    const composition = getStudioService().getComposition(session.subject, compositionId);
    if (!composition) throw new NotFoundError('Composition not found.');
    const versions = getStudioService().listVersions(session.subject, compositionId);
    return noStoreJson({ versions, currentVersion: composition.currentVersion, requestId: id });
  } catch (error) {
    return studioErrorResponse(error, id, 'studio.versions.list');
  }
}

export async function POST(request: Request, context: RouteContext) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireStudioOwner();
    const { id: compositionId } = await context.params;
    const payload = await readJsonBody(request, studioRestoreSchema);
    const composition = getStudioService().restoreComposition(
      session.subject,
      compositionId,
      payload.version,
    );
    return noStoreJson({ composition, requestId: id });
  } catch (error) {
    return studioErrorResponse(error, id, 'studio.versions.restore');
  }
}
