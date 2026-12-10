import { getThreeService } from '@/lib/modules/three';
import { threeExportSchema } from '@/lib/modules/three/schema';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';

import { requireThreeOwner, requireThreeOwnerRead, threeErrorResponse } from '../../../guard';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface Params {
  params: Promise<{ id: string }>;
}

export async function GET(request: Request, { params }: Params) {
  const id = requestId(request);
  try {
    const session = await requireThreeOwnerRead();
    const { id: projectId } = await params;
    const project = await getThreeService().projectDetail(session.subject, projectId);
    return noStoreJson({ exports: project?.exports ?? [], requestId: id });
  } catch (error) {
    return threeErrorResponse(error, id, 'three.exports.list');
  }
}

export async function POST(request: Request, { params }: Params) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireThreeOwner();
    const { id: projectId } = await params;
    const payload = await readJsonBody(request, threeExportSchema);
    const exported = await getThreeService().recordExport(session.subject, projectId, payload);
    return noStoreJson({ export: exported, requestId: id }, { status: 201 });
  } catch (error) {
    return threeErrorResponse(error, id, 'three.exports.record');
  }
}
