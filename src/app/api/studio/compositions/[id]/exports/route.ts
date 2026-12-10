import { getStudioService } from '@/lib/modules/studio';
import { studioExportSchema } from '@/lib/modules/studio/schema';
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
    if (!getStudioService().getComposition(session.subject, compositionId)) {
      throw new NotFoundError('Composition not found.');
    }
    const exports = getStudioService().listExports(session.subject, compositionId);
    return noStoreJson({ exports, requestId: id });
  } catch (error) {
    return studioErrorResponse(error, id, 'studio.exports.list');
  }
}

export async function POST(request: Request, context: RouteContext) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireStudioOwner();
    const { id: compositionId } = await context.params;
    const payload = await readJsonBody(request, studioExportSchema);
    const exported = await getStudioService().recordExport(session.subject, compositionId, payload);
    return noStoreJson({ export: exported, requestId: id }, { status: 201 });
  } catch (error) {
    return studioErrorResponse(error, id, 'studio.exports.create');
  }
}
