import { requireSession } from '@/lib/identity/request-session';
import {
  getGoogleIntegrationService,
  requireGoogleOwner,
  verifyGoogleOAuthConfiguration,
} from '@/lib/modules/google';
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
    requireGoogleOwner(session.subject);
    const result = await verifyGoogleOAuthConfiguration();
    await getGoogleIntegrationService().recordConfigVerified(session.subject, result.verified);
    logger.info('google.oauth.config_verified', {
      requestId: id,
      status: result.status,
      verified: result.verified,
    });
    return noStoreJson({ ...result, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('google.oauth.config_verify_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
