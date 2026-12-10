import { getBusinessIntelligenceService } from '@/lib/modules/business-intelligence';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';

import { businessErrorResponse, requireBusinessSession } from '../../http';
import { updateWorkspaceSchema } from '../../schema';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  const id = requestId(request);
  try {
    const ownerId = await requireBusinessSession();
    const { id: workspaceId } = await context.params;
    const overview = await getBusinessIntelligenceService().overview(ownerId, workspaceId);
    return noStoreJson({ overview, requestId: id });
  } catch (error) {
    return businessErrorResponse(error, id, 'workspaces.read');
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const ownerId = await requireBusinessSession();
    const { id: workspaceId } = await context.params;
    const payload = await readJsonBody(request, updateWorkspaceSchema);
    const workspace = await getBusinessIntelligenceService().updateWorkspace(
      ownerId,
      workspaceId,
      payload,
    );
    return noStoreJson({ workspace, requestId: id });
  } catch (error) {
    return businessErrorResponse(error, id, 'workspaces.update');
  }
}
