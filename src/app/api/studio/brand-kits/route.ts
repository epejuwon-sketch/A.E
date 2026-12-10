import { getStudioService } from '@/lib/modules/studio';
import { studioBrandKitSchema } from '@/lib/modules/studio/schema';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';

import { requireStudioOwner, requireStudioOwnerRead, studioErrorResponse } from '../guard';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request) {
  const id = requestId(request);
  try {
    const session = await requireStudioOwnerRead();
    const brandKits = getStudioService().listBrandKits(session.subject);
    return noStoreJson({ brandKits, requestId: id });
  } catch (error) {
    return studioErrorResponse(error, id, 'studio.brand_kits.list');
  }
}

export async function POST(request: Request) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireStudioOwner();
    const payload = await readJsonBody(request, studioBrandKitSchema);
    const brandKit = getStudioService().createBrandKit(session.subject, payload);
    return noStoreJson({ brandKit, requestId: id }, { status: 201 });
  } catch (error) {
    return studioErrorResponse(error, id, 'studio.brand_kits.create');
  }
}
