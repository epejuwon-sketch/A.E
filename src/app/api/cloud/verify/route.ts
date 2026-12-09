import { z } from 'zod';

import { requireSession } from '@/lib/identity/request-session';
import { requireGoogleOwner } from '@/lib/modules/google';
import { getGoogleCloudService } from '@/lib/modules/google-cloud';
import { toPublicError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const verifySchema = z.object({
  serviceId: z
    .enum([
      'google-cloud',
      'google-cloud-storage',
      'google-cloud-run',
      'google-cloud-build',
      'google-cloud-monitoring',
      'google-cloud-logging',
      'google-cloud-billing',
      'firebase',
      'firestore',
    ])
    .default('google-cloud'),
  projectId: z.string().trim().min(1).max(63).optional(),
  region: z.string().trim().min(1).max(40).optional(),
  serviceName: z.string().trim().min(1).max(200).optional(),
  operations: z.boolean().optional(),
});

export async function POST(request: Request) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireSession();
    requireGoogleOwner(session.subject);
    const payload = await readJsonBody(request, verifySchema);
    const service = getGoogleCloudService();
    const result = payload.operations
      ? await service.verifyOperations(session.subject)
      : await service.verify(session.subject, payload.serviceId, payload.projectId, {
          region: payload.region,
          serviceName: payload.serviceName,
        });
    return noStoreJson({ result, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
