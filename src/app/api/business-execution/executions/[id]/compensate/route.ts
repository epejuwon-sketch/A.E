import { getBusinessExecutionService } from '@/lib/modules/business-execution';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';
import { z } from 'zod';

import { businessExecutionErrorResponse, requireBusinessExecutionSession } from '../../../http';

const bodySchema = z.object({ stepId: z.uuid() }).strict();

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const ownerId = await requireBusinessExecutionSession({ write: true });
    const { id: executionId } = await context.params;
    const payload = await readJsonBody(request, bodySchema);
    const execution = await getBusinessExecutionService().compensateStep(
      ownerId,
      executionId,
      payload.stepId,
    );
    return noStoreJson({ execution, requestId: id });
  } catch (error) {
    return businessExecutionErrorResponse(error, id, 'executions.compensate');
  }
}
