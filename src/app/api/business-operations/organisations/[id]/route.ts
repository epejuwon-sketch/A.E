import { getBusinessOperationsService } from '@/lib/modules/business-operations';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';

import { businessOperationsErrorResponse, requireBusinessOperationsSession } from '../../http';
import { updateOrganisationSchema } from '../../schema';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  const id = requestId(request);
  try {
    const ownerId = await requireBusinessOperationsSession();
    const { id: organisationId } = await context.params;
    const overview = await getBusinessOperationsService().overview(ownerId, organisationId);
    return noStoreJson({ overview, requestId: id });
  } catch (error) {
    return businessOperationsErrorResponse(error, id, 'organisations.read');
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const ownerId = await requireBusinessOperationsSession();
    const { id: organisationId } = await context.params;
    const payload = await readJsonBody(request, updateOrganisationSchema);
    const organisation = await getBusinessOperationsService().updateOrganisation(
      ownerId,
      organisationId,
      payload,
    );
    return noStoreJson({ organisation, requestId: id });
  } catch (error) {
    return businessOperationsErrorResponse(error, id, 'organisations.update');
  }
}
