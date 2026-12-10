import { getBusinessOperationsService } from '@/lib/modules/business-operations';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';

import { businessOperationsErrorResponse, requireBusinessOperationsSession } from '../http';
import { createOrganisationSchema } from '../schema';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request) {
  const id = requestId(request);
  try {
    const ownerId = await requireBusinessOperationsSession();
    const organisations = await getBusinessOperationsService().listOrganisations(ownerId);
    return noStoreJson({ organisations, requestId: id });
  } catch (error) {
    return businessOperationsErrorResponse(error, id, 'organisations.list');
  }
}

export async function POST(request: Request) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const ownerId = await requireBusinessOperationsSession();
    const payload = await readJsonBody(request, createOrganisationSchema);
    const organisation = await getBusinessOperationsService().createOrganisation(ownerId, payload);
    return noStoreJson({ organisation, requestId: id }, { status: 201 });
  } catch (error) {
    return businessOperationsErrorResponse(error, id, 'organisations.create');
  }
}
