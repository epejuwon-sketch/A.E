import { getBusinessIntelligenceService } from '@/lib/modules/business-intelligence';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';

import { businessErrorResponse, requireBusinessSession } from '../../http';
import { compareSchema } from '../../schema';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(request: Request) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const ownerId = await requireBusinessSession();
    const payload = await readJsonBody(request, compareSchema);
    const comparison = await getBusinessIntelligenceService().compareCompetitors(
      ownerId,
      payload.workspaceId,
      payload.competitorIds,
    );
    return noStoreJson({ comparison, requestId: id });
  } catch (error) {
    return businessErrorResponse(error, id, 'competitors.compare');
  }
}
