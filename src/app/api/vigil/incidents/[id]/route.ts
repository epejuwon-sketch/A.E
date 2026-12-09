import { getVigilService } from '@/lib/modules/vigil';
import { incidentIdSchema, updateIncidentSchema } from '@/lib/modules/vigil/validation';
import { NotFoundError, ValidationError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';

import { enforceVigilRateLimit, requireVigilOwner, vigilErrorResponse } from '../../guard';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const id = requestId(request);
  try {
    enforceVigilRateLimit(request);
    const session = await requireVigilOwner();
    const params = await context.params;
    const incidentId = incidentIdSchema.parse(params.id);
    const incident = await getVigilService().incident(session.subject, incidentId);
    if (!incident) throw new NotFoundError('Incident not found.');
    return noStoreJson({ incident, requestId: id });
  } catch (error) {
    return vigilErrorResponse(error, id, '/api/vigil/incidents/[id]');
  }
}

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    enforceVigilRateLimit(request);
    const session = await requireVigilOwner();
    const params = await context.params;
    const incidentId = incidentIdSchema.parse(params.id);
    const payload = await readJsonBody(request, updateIncidentSchema);
    const incident = await getVigilService().updateIncident(session.subject, incidentId, payload);
    return noStoreJson({ incident, requestId: id });
  } catch (error) {
    if (error instanceof Error && error.name === 'ZodError') {
      return vigilErrorResponse(
        new ValidationError('The incident update is invalid.'),
        id,
        '/api/vigil/incidents/[id]',
      );
    }
    return vigilErrorResponse(error, id, '/api/vigil/incidents/[id]');
  }
}
