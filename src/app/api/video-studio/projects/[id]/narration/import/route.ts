import { getVideoService } from '@/lib/modules/video';
import { videoNarrationImportSchema } from '@/lib/modules/video/schema';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';

import { requireVideoOwner, videoErrorResponse } from '../../../../guard';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function POST(request: Request, context: RouteContext) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireVideoOwner();
    const { id: projectId } = await context.params;
    const payload = await readJsonBody(request, videoNarrationImportSchema);
    const project = await getVideoService().importNarrationAudio(
      session.subject,
      projectId,
      payload,
    );
    return noStoreJson({ project, requestId: id }, { status: 201 });
  } catch (error) {
    return videoErrorResponse(error, id, 'video.narration.import');
  }
}
