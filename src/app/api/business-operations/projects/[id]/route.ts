import { getBusinessOperationsService } from '@/lib/modules/business-operations';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';

import { businessOperationsErrorResponse, requireBusinessOperationsSession } from '../../http';
import { updateProjectSchema } from '../../schema';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  const id = requestId(request);
  try {
    const ownerId = await requireBusinessOperationsSession();
    const { id: projectId } = await context.params;
    const project = await getBusinessOperationsService().getProject(ownerId, projectId);
    return noStoreJson({ project, requestId: id });
  } catch (error) {
    return businessOperationsErrorResponse(error, id, 'projects.read');
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const ownerId = await requireBusinessOperationsSession();
    const { id: projectId } = await context.params;
    const payload = await readJsonBody(request, updateProjectSchema);
    const project = await getBusinessOperationsService().updateProject(ownerId, projectId, payload);
    return noStoreJson({ project, requestId: id });
  } catch (error) {
    return businessOperationsErrorResponse(error, id, 'projects.update');
  }
}
