import { getStudioService } from '@/lib/modules/studio';
import { studioCompositionUpdateSchema } from '@/lib/modules/studio/schema';
import { NotFoundError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';

import { requireStudioOwner, requireStudioOwnerRead, studioErrorResponse } from '../../guard';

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
    return noStoreJson({ composition, requestId: id });
  } catch (error) {
    return studioErrorResponse(error, id, 'studio.compositions.get');
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireStudioOwner();
    const { id: compositionId } = await context.params;
    const payload = await readJsonBody(request, studioCompositionUpdateSchema, 512 * 1024);
    const composition = getStudioService().saveComposition(session.subject, compositionId, payload);
    return noStoreJson({ composition, requestId: id });
  } catch (error) {
    return studioErrorResponse(error, id, 'studio.compositions.save');
  }
}

export async function DELETE(request: Request, context: RouteContext) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireStudioOwner();
    const { id: compositionId } = await context.params;
    const deleted = getStudioService().deleteComposition(session.subject, compositionId);
    if (!deleted) throw new NotFoundError('Composition not found.');
    return noStoreJson({ deleted: true, compositionId, requestId: id });
  } catch (error) {
    return studioErrorResponse(error, id, 'studio.compositions.delete');
  }
}
