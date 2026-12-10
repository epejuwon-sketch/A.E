import { getVigilService } from '@/lib/modules/vigil';
import { securityEventQuerySchema, queryObject } from '@/lib/modules/vigil/validation';
import { ValidationError } from '@/lib/platform/errors';
import { noStoreJson, requestId } from '@/lib/platform/http';

import { enforceVigilRateLimit, requireVigilOwner, vigilErrorResponse } from '../guard';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request) {
  const id = requestId(request);
  try {
    enforceVigilRateLimit(request);
    const session = await requireVigilOwner();
    const parsed = securityEventQuerySchema.safeParse(queryObject(new URL(request.url)));
    if (!parsed.success) {
      throw new ValidationError('The security event filters are invalid.', {
        issues: parsed.error.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
      });
    }
    const page = await getVigilService().events(session.subject, parsed.data);
    return noStoreJson({ ...page, requestId: id });
  } catch (error) {
    return vigilErrorResponse(error, id, '/api/vigil/events');
  }
}
