import { getBusinessIntelligenceService } from '@/lib/modules/business-intelligence';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';

import { businessErrorResponse, requireBusinessSession } from '../../../http';
import { reportSchema } from '../../../schema';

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
    const payload = await readJsonBody(request, reportSchema);
    const report = await getBusinessIntelligenceService().generateReport(
      ownerId,
      workspaceId,
      payload,
    );
    return noStoreJson({ report, requestId: id }, { status: 201 });
  } catch (error) {
    return businessErrorResponse(error, id, 'reports.generate');
  }
}
