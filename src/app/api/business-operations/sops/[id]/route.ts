import { getBusinessOperationsService } from '@/lib/modules/business-operations';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';

import { businessOperationsErrorResponse, requireBusinessOperationsSession } from '../../http';
import { updateSopSchema } from '../../schema';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  const id = requestId(request);
  try {
    const ownerId = await requireBusinessOperationsSession();
    const { id: sopId } = await context.params;
    const versions = await getBusinessOperationsService().listSopVersions(ownerId, sopId);
    return noStoreJson({ versions, requestId: id });
  } catch (error) {
    return businessOperationsErrorResponse(error, id, 'sops.versions');
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const ownerId = await requireBusinessOperationsSession();
    const { id: sopId } = await context.params;
    const payload = await readJsonBody(request, updateSopSchema);
    const sop = await getBusinessOperationsService().updateSop(ownerId, sopId, payload);
    return noStoreJson({ sop, requestId: id });
  } catch (error) {
    return businessOperationsErrorResponse(error, id, 'sops.update');
  }
}
