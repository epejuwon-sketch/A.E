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
    const kind = url.searchParams.get('kind')?.trim() || 'deployment';
    if (!projectId) throw new ValidationError('projectId is required.');
    const service = getGoogleCloudService();
    if (kind === 'service') {
      const region = url.searchParams.get('region')?.trim();
      const serviceName = url.searchParams.get('serviceName')?.trim();
      if (!region || !serviceName) {
        throw new ValidationError('region and serviceName are required for a service incident.');
      }
      return noStoreJson({
        result: await service.investigateService(session.subject, {
          projectId,
          region,
          serviceName,
          windowMinutes: Math.min(
            1_440,
            Math.max(5, Number(url.searchParams.get('windowMinutes') ?? 60) || 60),
          ),
        }),
        requestId: id,
      });
    }
    if (kind === 'firebase') {
      return noStoreJson({
        result: await service.investigateFirebase(session.subject, { projectId }),
        requestId: id,
      });
    }
    return noStoreJson({
      result: await service.investigateDeployment(session.subject, {
        projectId,
        buildId: url.searchParams.get('buildId')?.trim() || undefined,
        region: url.searchParams.get('region')?.trim() || undefined,
        serviceName: url.searchParams.get('serviceName')?.trim() || undefined,
      }),
      requestId: id,
    });
  } catch (error) {
    const { status, body } = toPublicError(error);
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
