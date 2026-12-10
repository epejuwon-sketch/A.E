import { getBusinessOperationsService } from '@/lib/modules/business-operations';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';

import {
  businessOperationsErrorResponse,
  requireBusinessOperationsSession,
} from '../../../../http';
import { updateProjectTaskSchema } from '../../../../schema';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface RouteContext {
  params: Promise<{ id: string; taskId: string }>;
}

export async function PATCH(request: Request, context: RouteContext) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const ownerId = await requireBusinessOperationsSession();
    const { id: projectId, taskId } = await context.params;
    const payload = await readJsonBody(request, updateProjectTaskSchema);
    const project = await getBusinessOperationsService().updateProjectTask(
      ownerId,
      projectId,
      taskId,
      payload,
    );
    return noStoreJson({ project, requestId: id });
  } catch (error) {
    return businessOperationsErrorResponse(error, id, 'projects.tasks.update');
  }
}
