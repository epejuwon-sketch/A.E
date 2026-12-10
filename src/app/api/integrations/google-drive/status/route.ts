import { requireSession } from '@/lib/identity/request-session';
import { getDriveService } from '@/lib/modules/google-drive';
import { toDrivePublicError } from '@/lib/modules/google-drive/errors';
import { toPublicError } from '@/lib/platform/errors';
import { noStoreJson, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request) {
  const id = requestId(request);
  try {
    const session = await requireSession();
    const status = await getDriveService().status(session.subject);
    return noStoreJson({ status, requestId: id });
  } catch (error) {
    const drive = toDrivePublicError(error);
    if (drive) return noStoreJson({ ...drive.body, requestId: id }, { status: drive.status });
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('drive.status_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
