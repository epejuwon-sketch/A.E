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
    if (!projectId) throw new ValidationError('projectId is required.');
    const buildId = url.searchParams.get('buildId')?.trim();
    const result = buildId
      ? await getGoogleCloudService().inspectBuild(session.subject, { projectId, buildId })
      : await getGoogleCloudService().listBuilds(session.subject, { projectId, pageSize: 50 });
    return noStoreJson({ result, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
