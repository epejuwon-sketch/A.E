import { getVideoService } from '@/lib/modules/video';
import { videoDerivedSelectSchema } from '@/lib/modules/video/schema';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';

import { requireVideoOwner, videoErrorResponse } from '../../../../guard';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface RouteContext {
  params: Promise<{ id: string; derivedId: string }>;
}

export async function PATCH(request: Request, context: RouteContext) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireVideoOwner();
    const { id: projectId, derivedId } = await context.params;
    const payload = await readJsonBody(request, videoDerivedSelectSchema);
    const project = await getVideoService().selectDerived(
      session.subject,
      projectId,
      derivedId,
      payload.selected,
    );
    return noStoreJson({ project, requestId: id });
  } catch (error) {
    return videoErrorResponse(error, id, 'video.derived.select');
  }
}
