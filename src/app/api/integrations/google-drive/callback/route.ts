import { requireSession } from '@/lib/identity/request-session';
import { getDriveService } from '@/lib/modules/google-drive';
import { toDrivePublicError } from '@/lib/modules/google-drive/errors';
import { getServerEnv } from '@/lib/platform/env';
import { toPublicError } from '@/lib/platform/errors';
import { requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

function settingsRedirect(params: Record<string, string>): Response {
  const url = new URL('/settings', getServerEnv().APP_URL);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  return new Response(null, {
    status: 303,
    headers: { location: url.toString(), 'cache-control': 'no-store' },
  });
}

export async function GET(request: Request) {
  const id = requestId(request);
  try {
    const session = await requireSession();
    const url = new URL(request.url);
    if (url.searchParams.get('error')) {
      return settingsRedirect({ drive: 'denied' });
    }
    const code = url.searchParams.get('code') ?? '';
    const state = url.searchParams.get('state') ?? '';
    if (!code || !state) return settingsRedirect({ drive: 'invalid' });
    await getDriveService().completeConnection(session.subject, code, state);
    logger.info('drive.connected', { requestId: id });
    return settingsRedirect({ drive: 'connected' });
  } catch (error) {
    const drive = toDrivePublicError(error);
    if (drive) {
      logger.warn('drive.callback_failed', { requestId: id, code: drive.body.error.code });
      return settingsRedirect({ drive: 'error', reason: drive.body.error.code });
    }
    const { status } = toPublicError(error);
    if (status >= 500) logger.error('drive.callback_failed', { requestId: id, error });
    return settingsRedirect({ drive: 'error', reason: 'request_failed' });
  }
}
