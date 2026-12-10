import { getBusinessIntelligenceService } from '@/lib/modules/business-intelligence';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';

import { businessErrorResponse, requireBusinessSession } from '../http';
import { createWorkspaceSchema } from '../schema';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request) {
  const id = requestId(request);
  try {
    const ownerId = await requireBusinessSession();
    const workspaces = await getBusinessIntelligenceService().listWorkspaces(ownerId);
    return noStoreJson({ workspaces, requestId: id });
  } catch (error) {
    return businessErrorResponse(error, id, 'workspaces.list');
  }
}

export async function POST(request: Request) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const ownerId = await requireBusinessSession();
    const payload = await readJsonBody(request, createWorkspaceSchema);
    const workspace = await getBusinessIntelligenceService().createWorkspace(ownerId, payload);
    return noStoreJson({ workspace, requestId: id }, { status: 201 });
  } catch (error) {
    return businessErrorResponse(error, id, 'workspaces.create');
  }
}
