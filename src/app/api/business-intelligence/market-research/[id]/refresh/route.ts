import { getBusinessIntelligenceService } from '@/lib/modules/business-intelligence';
import { assertSameOrigin, noStoreJson, requestId } from '@/lib/platform/http';

import { businessErrorResponse, requireBusinessSession } from '../../../http';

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
    const { id: marketResearchId } = await context.params;
    const result = await getBusinessIntelligenceService().refreshMarketResearch(
      ownerId,
      marketResearchId,
    );
    return noStoreJson({ ...result, requestId: id });
  } catch (error) {
    return businessErrorResponse(error, id, 'market_research.refresh');
  }
}
