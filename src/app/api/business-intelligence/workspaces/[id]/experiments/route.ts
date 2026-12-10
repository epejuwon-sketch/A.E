import { getBusinessIntelligenceService } from '@/lib/modules/business-intelligence';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';

import { businessErrorResponse, requireBusinessSession } from '../../../http';
import { experimentSchema } from '../../../schema';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function POST(request: Request, context: RouteContext) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const ownerId = await requireBusinessSession();
    const { id: workspaceId } = await context.params;
    const payload = await readJsonBody(request, experimentSchema);
    const experiment = await getBusinessIntelligenceService().createExperiment(
      ownerId,
      workspaceId,
      payload,
    );
    return noStoreJson({ experiment, requestId: id }, { status: 201 });
  } catch (error) {
    return businessErrorResponse(error, id, 'experiments.create');
  }
}
