import { getBusinessIntelligenceService } from '@/lib/modules/business-intelligence';
import { noStoreJson, requestId } from '@/lib/platform/http';

import { businessErrorResponse, requireBusinessSession } from '../../http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  const id = requestId(request);
  try {
    const ownerId = await requireBusinessSession();
    const { id: reportId } = await context.params;
    const report = await getBusinessIntelligenceService().getReport(ownerId, reportId);
    return noStoreJson({ report, requestId: id });
  } catch (error) {
    return businessErrorResponse(error, id, 'reports.read');
  }
}
