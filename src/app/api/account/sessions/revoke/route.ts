import { z } from 'zod';

import { getOwnerService, requireOwnerSession } from '@/lib/modules/account';
import { requireSession } from '@/lib/identity/request-session';
import { toPublicError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';

export const dynamic = 'force-dynamic';

const schema = z.object({ sessionId: z.string().min(1).max(100) });

export async function POST(request: Request) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireSession();
    requireOwnerSession(session);
    const payload = await readJsonBody(request, schema);
    const revoked = await getOwnerService().revokeSession(payload.sessionId, session.sessionId);
    return noStoreJson({ revoked, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
