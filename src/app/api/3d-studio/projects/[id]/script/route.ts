import { getThreeService } from '@/lib/modules/three';
import { threeScriptCompileSchema } from '@/lib/modules/three/schema';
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
    const payload = await readJsonBody(request, threeScriptCompileSchema);
    const project = await getThreeService().saveScript(session.subject, projectId, payload);
    return noStoreJson({ project, requestId: id });
  } catch (error) {
    return threeErrorResponse(error, id, 'three.script.save');
  }
}
