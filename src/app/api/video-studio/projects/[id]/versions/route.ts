import { getVideoService } from '@/lib/modules/video';
import { videoVersionRestoreSchema } from '@/lib/modules/video/schema';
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
    return noStoreJson(
      { versions: project.versions, currentVersion: project.currentVersion, requestId: id },
      { status: 200 },
    );
  } catch (error) {
    return videoErrorResponse(error, id, 'video.versions.list');
  }
}

export async function POST(request: Request, context: RouteContext) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireVideoOwner();
    const { id: projectId } = await context.params;
    const payload = await readJsonBody(request, videoVersionRestoreSchema);
    const project = await getVideoService().restoreVersion(
      session.subject,
      projectId,
      payload.version,
    );
    return noStoreJson({ project, requestId: id });
  } catch (error) {
    return videoErrorResponse(error, id, 'video.versions.restore');
  }
}
