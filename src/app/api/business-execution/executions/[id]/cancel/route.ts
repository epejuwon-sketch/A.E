import { getBusinessExecutionService } from '@/lib/modules/business-execution';
import { assertSameOrigin, noStoreJson, requestId } from '@/lib/platform/http';

import { businessExecutionErrorResponse, requireBusinessExecutionSession } from '../../../http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const ownerId = await requireBusinessExecutionSession({ write: true });
    const { id: executionId } = await context.params;
    const execution = await getBusinessExecutionService().cancelExecution(ownerId, executionId);
    return noStoreJson({ execution, requestId: id });
  } catch (error) {
    return businessExecutionErrorResponse(error, id, 'executions.cancel');
  }
}
