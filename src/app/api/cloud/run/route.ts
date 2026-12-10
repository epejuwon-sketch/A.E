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
    const region = url.searchParams.get('region')?.trim();
    const serviceName = url.searchParams.get('serviceName')?.trim();
    if (!projectId) throw new ValidationError('projectId is required.');
    if (!region) throw new ValidationError('region is required.');
    const service = getGoogleCloudService();
    if (serviceName) {
      const result = await service.getRunService(session.subject, {
        projectId,
        region,
        serviceName,
      });
      return noStoreJson({ result, requestId: id });
    }
    if (url.searchParams.get('revisions') === 'true') {
      const result = await service.listRunRevisions(session.subject, {
        projectId,
        region,
        pageSize: 50,
      });
      return noStoreJson({ result, requestId: id });
    }
    const result = await service.listRunServices(session.subject, {
      projectId,
      region,
      pageSize: 50,
    });
    return noStoreJson({ result, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
