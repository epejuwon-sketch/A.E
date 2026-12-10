import { getBusinessExecutionService } from '@/lib/modules/business-execution';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';

import { businessExecutionErrorResponse, requireBusinessExecutionSession } from '../../../http';
import { decideExecutionApprovalSchema } from '../../../schema';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(
  request: Request,
  context: { params: Promise<{ planId: string; approvalId: string }> },
) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const ownerId = await requireBusinessExecutionSession({ write: true });
    const { planId, approvalId } = await context.params;
    const payload = await readJsonBody(request, decideExecutionApprovalSchema);
    const execution = await getBusinessExecutionService().decideApproval(
      ownerId,
      planId,
      approvalId,
      payload.decision,
    );
    return noStoreJson({ execution, requestId: id });
  } catch (error) {
    return businessExecutionErrorResponse(error, id, 'approvals.decide');
  }
}
