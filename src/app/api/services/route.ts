import { z } from 'zod';

import { requireSession } from '@/lib/identity/request-session';
import { getServiceManager } from '@/lib/modules/development/services/manager';
import { toPublicError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const schema = z.object({
  workspaceId: z.uuid(),
  name: z.string().min(1).max(80),
  serviceType: z.enum(['frontend', 'backend', 'worker']).default('backend'),
  frameworkId: z.string().min(1).max(80),
  projectPath: z.string().min(1).max(200).default('.'),
  dependencies: z.array(z.string().max(80)).max(20).optional(),
});

export async function GET(request: Request) {
  const id = requestId(request);
  try {
    const session = await requireSession();
    const workspaceId = new URL(request.url).searchParams.get('workspaceId');
    if (!workspaceId) {
      return noStoreJson(
        { error: { code: 'validation_error', message: 'workspaceId is required.' }, requestId: id },
        { status: 422 },
      );
    }
    const services = await getServiceManager().list(session.subject, workspaceId);
    return noStoreJson({ services, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('development.service_list_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}

export async function POST(request: Request) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireSession();
    const payload = await readJsonBody(request, schema);
    const service = await getServiceManager().create(session.subject, {
      workspaceId: payload.workspaceId,
      name: payload.name,
      serviceType: payload.serviceType,
      frameworkId: payload.frameworkId,
      projectPath: payload.projectPath,
      dependencies: payload.dependencies,
    });
    return noStoreJson({ service, requestId: id }, { status: 201 });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('development.service_create_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
