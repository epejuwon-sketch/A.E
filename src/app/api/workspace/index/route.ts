import { z } from 'zod';

import { requireSession } from '@/lib/identity/request-session';
import { requireGoogleOwner } from '@/lib/modules/google';
import { getWorkspaceService } from '@/lib/modules/google-workspace';
import { toPublicError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const indexSchema = z.object({
  fileId: z.string().trim().min(1).max(300),
});

export async function POST(request: Request) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireSession();
    requireGoogleOwner(session.subject);
    const payload = await readJsonBody(request, indexSchema);
    const result = await getWorkspaceService().indexDriveSource(session.subject, payload.fileId);
    return noStoreJson({ result, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
