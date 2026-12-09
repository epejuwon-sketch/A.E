import { z } from 'zod';

import { getOwnerService, requireOwnerSession } from '@/lib/modules/account';
import { requireSession } from '@/lib/identity/request-session';
import { toPublicError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

export const dynamic = 'force-dynamic';

const schema = z.object({
  currentPassword: z.string().min(1).max(512),
  newPassword: z.string().min(10).max(512),
});

export async function POST(request: Request) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireSession();
    requireOwnerSession(session);
    const payload = await readJsonBody(request, schema);
    const result = await getOwnerService().changePassword(
      payload.currentPassword,
      payload.newPassword,
      session.sessionId,
    );
    logger.info('account.password_changed', { requestId: id, subject: session.subject });
    return noStoreJson({ changed: true, ...result, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('account.password_change_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
