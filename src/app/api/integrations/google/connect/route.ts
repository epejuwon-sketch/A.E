import { z } from 'zod';

import { requireSession } from '@/lib/identity/request-session';
import { getGoogleIntegrationService, requireGoogleOwner } from '@/lib/modules/google';
import { toPublicError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const schema = z.object({ serviceId: z.string().min(1).max(80) });

export async function POST(request: Request) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireSession();
    requireGoogleOwner(session.subject);
    const payload = await readJsonBody(request, schema);
    const start = await getGoogleIntegrationService().connect(session.subject, payload.serviceId);
    logger.info('google.oauth.connect_started', {
      requestId: id,
      serviceId: payload.serviceId,
    });
    return noStoreJson({ ...start, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('google.oauth.connect_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
