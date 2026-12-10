import { requireSession } from '@/lib/identity/request-session';
import { getEmailIntelligenceService, requireEmailOwner } from '@/lib/modules/email-intelligence';
import { toPublicError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(request: Request) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireSession();
    requireEmailOwner(session.subject);
    const result = await getEmailIntelligenceService().cleanup(session.subject);
    return noStoreJson({ ...result, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('email.cleanup_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
