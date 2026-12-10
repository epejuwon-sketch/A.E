import { getBusinessExecutionService } from '@/lib/modules/business-execution';
import { NotFoundError } from '@/lib/platform/errors';
import { noStoreJson, requestId } from '@/lib/platform/http';

import { businessExecutionErrorResponse, requireBusinessExecutionSession } from '../../../http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const id = requestId(request);
  try {
    const ownerId = await requireBusinessExecutionSession();
    const { id: executionId } = await context.params;
    const execution = await getBusinessExecutionService().get(ownerId, executionId);
    if (!execution) throw new NotFoundError('Business execution not found.');
    return noStoreJson({
      executionId,
      attempts: execution.attempts,
      verifications: execution.verifications,
      events: execution.events,
      requestId: id,
    });
  } catch (error) {
    return businessExecutionErrorResponse(error, id, 'executions.evidence');
  }
}
