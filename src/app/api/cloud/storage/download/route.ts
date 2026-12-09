import { requireSession } from '@/lib/identity/request-session';
import { requireGoogleOwner } from '@/lib/modules/google';
import { getGoogleCloudService } from '@/lib/modules/google-cloud';
import { ValidationError, toPublicError } from '@/lib/platform/errors';
import { noStoreJson, requestId } from '@/lib/platform/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request) {
  const id = requestId(request);
  try {
    const session = await requireSession();
    requireGoogleOwner(session.subject);
    const url = new URL(request.url);
    const bucket = url.searchParams.get('bucket')?.trim();
    const objectName = url.searchParams.get('objectName')?.trim();
    if (!bucket || !objectName) {
      throw new ValidationError('bucket and objectName are required.');
    }
    const result = await getGoogleCloudService().downloadObject(
      session.subject,
      bucket,
      objectName,
    );
    const fileName = objectName.split('/').filter(Boolean).at(-1) ?? 'download';
    return new Response(Buffer.from(result.bytes), {
      headers: {
        'content-type': result.contentType ?? 'application/octet-stream',
        'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(fileName)}`,
        'cache-control': 'no-store, max-age=0',
        'x-a-e-sha256': result.sha256,
        'x-request-id': id,
      },
    });
  } catch (error) {
    const { status, body } = toPublicError(error);
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
