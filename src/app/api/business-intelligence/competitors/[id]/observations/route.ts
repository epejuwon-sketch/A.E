import { getBusinessIntelligenceService } from '@/lib/modules/business-intelligence';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';

import { businessErrorResponse, requireBusinessSession } from '../../../http';
import { observationSchema } from '../../../schema';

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
    const { id: competitorId } = await context.params;
    const payload = await readJsonBody(request, observationSchema);
    const result = await getBusinessIntelligenceService().addObservation(
      ownerId,
      competitorId,
      payload,
    );
    return noStoreJson({ ...result, requestId: id }, { status: result.duplicate ? 200 : 201 });
  } catch (error) {
    return businessErrorResponse(error, id, 'competitors.observations.create');
  }
}
