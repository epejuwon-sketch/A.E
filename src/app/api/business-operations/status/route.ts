import { getBusinessOperationsService } from '@/lib/modules/business-operations';
import { noStoreJson, requestId } from '@/lib/platform/http';

import { businessOperationsErrorResponse, requireBusinessOperationsSession } from '../http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request) {
  const id = requestId(request);
  try {
    const ownerId = await requireBusinessOperationsSession();
    const status = await getBusinessOperationsService().status(ownerId);
    return noStoreJson({ status, requestId: id });
  } catch (error) {
    return businessOperationsErrorResponse(error, id, 'status');
  }
}
