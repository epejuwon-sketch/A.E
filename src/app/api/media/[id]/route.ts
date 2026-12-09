import { z } from 'zod';

import { getMultimodalService } from '@/lib/modules/multimodal';
import { NotFoundError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

import { multimodalErrorResponse, requireMultimodalOwner } from '../../multimodal/guard';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const renameSchema = z.object({ name: z.string().trim().min(1).max(200) }).strict();

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function PATCH(request: Request, context: RouteContext) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireMultimodalOwner();
    const { id: assetId } = await context.params;
    const payload = await readJsonBody(request, renameSchema);
    const asset = await getMultimodalService().renameMedia(session.subject, assetId, payload.name);
    return noStoreJson({ asset, requestId: id });
  } catch (error) {
    return multimodalErrorResponse(error, id, 'media.rename');
  }
}

export async function DELETE(request: Request, context: RouteContext) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireMultimodalOwner();
    const { id: assetId } = await context.params;
    const removed = await getMultimodalService().removeMedia(session.subject, assetId);
    if (!removed) throw new NotFoundError('Media asset not found.');
    logger.info('multimodal.asset_deleted', { requestId: id, assetId });
    return noStoreJson({ deleted: true, requestId: id });
  } catch (error) {
    return multimodalErrorResponse(error, id, 'media.delete');
  }
}
