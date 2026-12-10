import { getBusinessExecutionService } from '@/lib/modules/business-execution';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';

import { businessExecutionErrorResponse, requireBusinessExecutionSession } from '../http';
import { createExecutionSchema } from '../schema';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request) {
  const id = requestId(request);
  try {
    const ownerId = await requireBusinessExecutionSession();
    const url = new URL(request.url);
    const executions = await getBusinessExecutionService().list(ownerId, {
      organisationId: url.searchParams.get('organisationId'),
      limit: 50,
    });
    return noStoreJson({ executions, requestId: id });
  } catch (error) {
    return businessExecutionErrorResponse(error, id, 'executions.list');
  }
}

export async function POST(request: Request) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const ownerId = await requireBusinessExecutionSession({ write: true });
    const payload = await readJsonBody(request, createExecutionSchema);
    const execution = await getBusinessExecutionService().createExecution(ownerId, payload);
    return noStoreJson({ execution, requestId: id }, { status: 201 });
  } catch (error) {
    return businessExecutionErrorResponse(error, id, 'executions.create');
  }
}
