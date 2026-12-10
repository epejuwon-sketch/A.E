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
    const projectId = url.searchParams.get('projectId')?.trim();
    const bucket = url.searchParams.get('bucket')?.trim();
    const object = url.searchParams.get('objectName')?.trim();
    const service = getGoogleCloudService();
    if (object) {
      if (!bucket) throw new ValidationError('bucket is required.');
      const result = await service.getObject(session.subject, bucket, object);
      return noStoreJson({ result, requestId: id });
    }
    if (bucket) {
      const result = await service.listObjects(session.subject, {
        bucket,
        prefix: url.searchParams.get('prefix')?.trim() || undefined,
        pageSize: 50,
      });
      return noStoreJson({ result, requestId: id });
    }
    if (!projectId) throw new ValidationError('projectId or bucket is required.');
    const result = await service.listBuckets(session.subject, { projectId, pageSize: 50 });
    return noStoreJson({ result, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
