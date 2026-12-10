import { getBusinessIntelligenceService } from '@/lib/modules/business-intelligence';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';

import { businessErrorResponse, requireBusinessSession } from '../../http';
import { updateExperimentSchema } from '../../schema';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function PATCH(request: Request, context: RouteContext) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const ownerId = await requireBusinessSession();
    const { id: experimentId } = await context.params;
    const payload = await readJsonBody(request, updateExperimentSchema);
    const experiment = await getBusinessIntelligenceService().updateExperiment(
      ownerId,
      experimentId,
      payload,
    );
    return noStoreJson({ experiment, requestId: id });
  } catch (error) {
    return businessErrorResponse(error, id, 'experiments.update');
  }
}
