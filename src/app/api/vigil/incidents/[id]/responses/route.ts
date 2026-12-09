import { getVigilService } from '@/lib/modules/vigil';
import { incidentIdSchema, requestResponseSchema } from '@/lib/modules/vigil/validation';
import { ValidationError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';

import { enforceVigilRateLimit, requireVigilOwner, vigilErrorResponse } from '../../../guard';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    enforceVigilRateLimit(request);
    const session = await requireVigilOwner();
    const params = await context.params;
    const incidentId = incidentIdSchema.parse(params.id);
    const payload = await readJsonBody(request, requestResponseSchema);
    const response = await getVigilService().requestResponse(session.subject, incidentId, {
      ...payload,
      actingSessionId: session.sessionId,
    });
    return noStoreJson({ response, requestId: id }, { status: 201 });
  } catch (error) {
    if (error instanceof Error && error.name === 'ZodError') {
      return vigilErrorResponse(
        new ValidationError('The incident identifier or response request is invalid.'),
        id,
        '/api/vigil/incidents/[id]/responses',
      );
    }
    return vigilErrorResponse(error, id, '/api/vigil/incidents/[id]/responses');
  }
}
