import { getBusinessOperationsService } from '@/lib/modules/business-operations';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';

import {
  businessOperationsErrorResponse,
  requireBusinessOperationsSession,
} from '../../../../http';
import { createInteractionSchema } from '../../../../schema';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function POST(request: Request, context: RouteContext) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const ownerId = await requireBusinessOperationsSession();
    const { id: contactId } = await context.params;
    const payload = await readJsonBody(request, createInteractionSchema);
    const interaction = await getBusinessOperationsService().addInteraction(
      ownerId,
      contactId,
      payload,
    );
    return noStoreJson({ interaction, requestId: id }, { status: 201 });
  } catch (error) {
    return businessOperationsErrorResponse(error, id, 'crm.interactions.create');
  }
}
