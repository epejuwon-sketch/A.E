import { z } from 'zod';

import { requireSession } from '@/lib/identity/request-session';
import {
  deleteGoogleOAuthConfig,
  getGoogleIntegrationService,
  getGoogleOAuthConfigView,
  requireGoogleOwner,
  saveGoogleOAuthConfig,
} from '@/lib/modules/google';
import { toPublicError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const schema = z.object({
  clientId: z.string().trim().min(10).max(500),
  clientSecret: z.string().trim().min(8).max(500),
  redirectUri: z.string().trim().min(10).max(1000),
});

export async function GET(request: Request) {
  const id = requestId(request);
  try {
    const session = await requireSession();
    requireGoogleOwner(session.subject);
    return noStoreJson({ config: await getGoogleOAuthConfigView(), requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}

export async function PUT(request: Request) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireSession();
    requireGoogleOwner(session.subject);
    const payload = await readJsonBody(request, schema);
    const config = await saveGoogleOAuthConfig(payload);
    await getGoogleIntegrationService().recordConfigSaved(session.subject);
    logger.info('google.oauth.config_saved', { requestId: id, source: config.source });
    return noStoreJson({ config, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('google.oauth.config_save_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}

export async function DELETE(request: Request) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireSession();
    requireGoogleOwner(session.subject);
    await deleteGoogleOAuthConfig();
    await getGoogleIntegrationService().recordConfigSaved(session.subject);
    return noStoreJson({ deleted: true, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
