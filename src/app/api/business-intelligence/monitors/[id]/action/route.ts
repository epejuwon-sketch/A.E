import { getBusinessIntelligenceService } from '@/lib/modules/business-intelligence';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';

import { businessErrorResponse, requireBusinessSession } from '../../../http';
import { monitorActionSchema } from '../../../schema';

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
    const { id: monitorId } = await context.params;
    const payload = await readJsonBody(request, monitorActionSchema);
    const monitor = await getBusinessIntelligenceService().controlMonitor(
      ownerId,
      monitorId,
      payload.action,
    );
    return noStoreJson({ monitor, requestId: id });
  } catch (error) {
    return businessErrorResponse(error, id, 'monitors.action');
  }
}
