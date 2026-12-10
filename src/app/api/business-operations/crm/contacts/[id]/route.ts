import { getBusinessOperationsService } from '@/lib/modules/business-operations';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';

import { businessOperationsErrorResponse, requireBusinessOperationsSession } from '../../../http';
import { updateContactSchema } from '../../../schema';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function PATCH(request: Request, context: RouteContext) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const ownerId = await requireBusinessOperationsSession();
    const { id: contactId } = await context.params;
    const payload = await readJsonBody(request, updateContactSchema);
    const contact = await getBusinessOperationsService().updateContact(ownerId, contactId, payload);
    return noStoreJson({ contact, requestId: id });
  } catch (error) {
    return businessOperationsErrorResponse(error, id, 'crm.contacts.update');
  }
}
