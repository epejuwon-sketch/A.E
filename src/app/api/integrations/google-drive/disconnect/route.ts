import { requireSession } from '@/lib/identity/request-session';
import { getDriveService } from '@/lib/modules/google-drive';
import { toDrivePublicError } from '@/lib/modules/google-drive/errors';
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
    const result = await getDriveService().disconnect(session.subject);
    logger.info('drive.disconnected', {
      requestId: id,
      revokedRemotely: result.revokedRemotely,
    });
    return noStoreJson({ ...result, requestId: id });
  } catch (error) {
    const drive = toDrivePublicError(error);
    if (drive) return noStoreJson({ ...drive.body, requestId: id }, { status: drive.status });
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('drive.disconnect_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
