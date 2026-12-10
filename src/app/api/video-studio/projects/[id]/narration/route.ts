import { getVideoService } from '@/lib/modules/video';
import { videoNarrationCreateSchema } from '@/lib/modules/video/schema';
import { NotFoundError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';

import { requireVideoOwner, requireVideoOwnerRead, videoErrorResponse } from '../../../guard';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  const id = requestId(request);
  try {
    const session = await requireVideoOwnerRead();
    const { id: projectId } = await context.params;
    const project = await getVideoService().projectDetail(session.subject, projectId);
    if (!project) throw new NotFoundError('Video project not found.');
    return noStoreJson({ narration: project.narration, requestId: id });
  } catch (error) {
    return videoErrorResponse(error, id, 'video.narration.list');
  }
}

export async function POST(request: Request, context: RouteContext) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireVideoOwner();
    const { id: projectId } = await context.params;
    const payload = await readJsonBody(request, videoNarrationCreateSchema);
    const script = await getVideoService().createNarration(session.subject, projectId, payload);
    return noStoreJson({ script, requestId: id }, { status: 201 });
  } catch (error) {
    return videoErrorResponse(error, id, 'video.narration.create');
  }
}
