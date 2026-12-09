import { z } from 'zod';

import { requireSession } from '@/lib/identity/request-session';
import { requireGoogleOwner } from '@/lib/modules/google';
import { getWorkspaceService } from '@/lib/modules/google-workspace';
import { toPublicError } from '@/lib/platform/errors';
import {
  assertSameOrigin,
  noStoreJson,
  readOptionalJsonBody,
  requestId,
} from '@/lib/platform/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const verifySchema = z.object({
  serviceId: z
    .enum(['google-drive', 'google-docs', 'google-sheets', 'google-slides', 'google-forms'])
    .optional(),
});

export async function POST(request: Request) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireSession();
    requireGoogleOwner(session.subject);
    const payload = await readOptionalJsonBody(request, verifySchema);
    const service = getWorkspaceService();
    const result = payload?.serviceId
      ? await service.verify(session.subject, payload.serviceId)
      : await service.verifyAll(session.subject);
    return noStoreJson({ result, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
