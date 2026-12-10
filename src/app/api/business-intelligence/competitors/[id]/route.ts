import { getBusinessIntelligenceService } from '@/lib/modules/business-intelligence';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';

import { businessErrorResponse, requireBusinessSession } from '../../http';
import { updateCompetitorSchema } from '../../schema';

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
    const { id: competitorId } = await context.params;
    const payload = await readJsonBody(request, updateCompetitorSchema);
    const competitor = await getBusinessIntelligenceService().updateCompetitor(
      ownerId,
      competitorId,
      payload,
    );
    return noStoreJson({ competitor, requestId: id });
  } catch (error) {
    return businessErrorResponse(error, id, 'competitors.update');
  }
}
