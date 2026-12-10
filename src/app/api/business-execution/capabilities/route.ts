import { getBusinessExecutionService } from '@/lib/modules/business-execution';
import { noStoreJson, requestId } from '@/lib/platform/http';

import { businessExecutionErrorResponse, requireBusinessExecutionSession } from '../http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request) {
  const id = requestId(request);
  try {
    const ownerId = await requireBusinessExecutionSession();
    const organisationId = new URL(request.url).searchParams.get('organisationId');
    const overview = await getBusinessExecutionService().overview(ownerId, organisationId);
    return noStoreJson({
      capabilities: overview.actionAvailability,
      settingsByOrganisation: overview.settingsByOrganisation,
      status: overview.status,
      requestId: id,
    });
  } catch (error) {
    return businessExecutionErrorResponse(error, id, 'capabilities');
  }
}
