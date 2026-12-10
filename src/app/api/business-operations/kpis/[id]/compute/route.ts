import { getBusinessOperationsService } from '@/lib/modules/business-operations';
import { assertSameOrigin, noStoreJson, requestId } from '@/lib/platform/http';

import { businessOperationsErrorResponse, requireBusinessOperationsSession } from '../../../http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function POST(request: Request, context: RouteContext) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const ownerId = await requireBusinessOperationsSession();
    const { id: kpiId } = await context.params;
    const result = await getBusinessOperationsService().computeKpi(ownerId, kpiId);
    return noStoreJson({ result, requestId: id });
  } catch (error) {
    return businessOperationsErrorResponse(error, id, 'kpis.compute');
  }
}
