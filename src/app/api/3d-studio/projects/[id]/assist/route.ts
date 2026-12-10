import { getThreeService } from '@/lib/modules/three';
import { threeAssistSchema } from '@/lib/modules/three/schema';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';

import { requireThreeOwner, threeErrorResponse } from '../../../guard';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface Params {
  params: Promise<{ id: string }>;
}

export async function POST(request: Request, { params }: Params) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireThreeOwner();
    const { id: projectId } = await params;
    const payload = await readJsonBody(request, threeAssistSchema);
    const result = await getThreeService().assist(session.subject, projectId, payload);
    return noStoreJson({ result, requestId: id });
  } catch (error) {
    return threeErrorResponse(error, id, 'three.assist');
  }
}
