import { getVigilService } from '@/lib/modules/vigil';
import {
  createIncidentSchema,
  incidentQuerySchema,
  queryObject,
} from '@/lib/modules/vigil/validation';
import { ValidationError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';

import { enforceVigilRateLimit, requireVigilOwner, vigilErrorResponse } from '../guard';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request) {
  const id = requestId(request);
  try {
    enforceVigilRateLimit(request);
    const session = await requireVigilOwner();
    const parsed = incidentQuerySchema.safeParse(queryObject(new URL(request.url)));
    if (!parsed.success) throw new ValidationError('The incident filters are invalid.');
    const page = await getVigilService().incidents(session.subject, parsed.data);
    return noStoreJson({ ...page, requestId: id });
  } catch (error) {
    return vigilErrorResponse(error, id, '/api/vigil/incidents');
  }
}

export async function POST(request: Request) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    enforceVigilRateLimit(request);
    const session = await requireVigilOwner();
    const payload = await readJsonBody(request, createIncidentSchema);
    const incident = await getVigilService().createIncident(session.subject, payload);
    return noStoreJson({ incident, requestId: id }, { status: 201 });
  } catch (error) {
    return vigilErrorResponse(error, id, '/api/vigil/incidents');
  }
}
