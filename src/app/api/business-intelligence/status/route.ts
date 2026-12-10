import { getBusinessIntelligenceService } from '@/lib/modules/business-intelligence';
import { noStoreJson, requestId } from '@/lib/platform/http';

import { businessErrorResponse, requireBusinessSession } from '../http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request) {
  const id = requestId(request);
  try {
    const ownerId = await requireBusinessSession();
    const status = await getBusinessIntelligenceService().status(ownerId);
    return noStoreJson({ status, requestId: id });
  } catch (error) {
    return businessErrorResponse(error, id, 'status.read');
  }
}
