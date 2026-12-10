import { getBusinessOperationsService } from '@/lib/modules/business-operations';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';

import { businessOperationsErrorResponse, requireBusinessOperationsSession } from '../../../http';
import { approvalDecisionSchema } from '../../../schema';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface RouteContext {
  params: Promise<{ planId: string; approvalId: string }>;
}

export async function POST(request: Request, context: RouteContext) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const ownerId = await requireBusinessOperationsSession();
    const { planId, approvalId } = await context.params;
    const payload = await readJsonBody(request, approvalDecisionSchema);
    const decision = await getBusinessOperationsService().decideApproval(
      ownerId,
      planId,
      approvalId,
      payload.decision,
    );
    return noStoreJson({ decision, requestId: id });
  } catch (error) {
    return businessOperationsErrorResponse(error, id, 'approvals.decide');
  }
}
