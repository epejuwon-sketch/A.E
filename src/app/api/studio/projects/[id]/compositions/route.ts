import { getStudioService } from '@/lib/modules/studio';
import { studioCompositionCreateSchema } from '@/lib/modules/studio/schema';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';

import { requireStudioOwner, studioErrorResponse } from '../../../guard';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function POST(request: Request, context: RouteContext) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireStudioOwner();
    const { id: projectId } = await context.params;
    const payload = await readJsonBody(request, studioCompositionCreateSchema, 512 * 1024);
    const composition = getStudioService().createComposition(session.subject, projectId, payload);
    return noStoreJson({ composition, requestId: id }, { status: 201 });
  } catch (error) {
    return studioErrorResponse(error, id, 'studio.compositions.create');
  }
}
