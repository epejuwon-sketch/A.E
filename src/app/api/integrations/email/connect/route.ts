import { requireSession } from '@/lib/identity/request-session';
import { getEmailIntelligenceService, requireEmailOwner } from '@/lib/modules/email-intelligence';
import { toPublicError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

import { connectEmailSchema } from '../schema';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(request: Request) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireSession();
    requireEmailOwner(session.subject);
    const payload = await readJsonBody(request, connectEmailSchema);
    const start = await getEmailIntelligenceService().connect(
      session.subject,
      payload.loginHint ?? null,
    );
    logger.info('email.oauth.connect_started', { requestId: id, provider: start.provider });
    return noStoreJson({ ...start, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('email.oauth.connect_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
