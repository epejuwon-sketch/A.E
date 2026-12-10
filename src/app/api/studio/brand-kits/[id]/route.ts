import { getStudioService } from '@/lib/modules/studio';
import { studioBrandKitSchema } from '@/lib/modules/studio/schema';
import { NotFoundError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';

import { requireStudioOwner, studioErrorResponse } from '../../guard';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function PATCH(request: Request, context: RouteContext) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireStudioOwner();
    const { id: brandKitId } = await context.params;
    const payload = await readJsonBody(request, studioBrandKitSchema);
    const brandKit = getStudioService().updateBrandKit(session.subject, brandKitId, payload);
    return noStoreJson({ brandKit, requestId: id });
  } catch (error) {
    return studioErrorResponse(error, id, 'studio.brand_kits.update');
  }
}

export async function DELETE(request: Request, context: RouteContext) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireStudioOwner();
    const { id: brandKitId } = await context.params;
    const deleted = getStudioService().deleteBrandKit(session.subject, brandKitId);
    if (!deleted) throw new NotFoundError('Brand kit not found.');
    return noStoreJson({ deleted: true, brandKitId, requestId: id });
  } catch (error) {
    return studioErrorResponse(error, id, 'studio.brand_kits.delete');
  }
}
