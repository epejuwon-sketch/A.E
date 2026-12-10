import { getBusinessOperationsService } from '@/lib/modules/business-operations';
import { noStoreJson, requestId } from '@/lib/platform/http';

import { businessOperationsErrorResponse, requireBusinessOperationsSession } from '../http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request) {
  const id = requestId(request);
  try {
    const ownerId = await requireBusinessOperationsSession();
    const organisationId = new URL(request.url).searchParams.get('organisationId');
    const overview = await getBusinessOperationsService().overview(ownerId, organisationId);
    return noStoreJson({ overview, requestId: id });
  } catch (error) {
    return businessOperationsErrorResponse(error, id, 'overview');
  }
}
