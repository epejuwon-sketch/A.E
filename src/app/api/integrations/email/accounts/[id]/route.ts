import { requireSession } from '@/lib/identity/request-session';
import { getEmailIntelligenceService, requireEmailOwner } from '@/lib/modules/email-intelligence';
import { toPublicError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

import { updateEmailAccountSchema } from '../../schema';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function PATCH(request: Request, context: RouteContext) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireSession();
    requireEmailOwner(session.subject);
    const { id: accountId } = await context.params;
    const payload = await readJsonBody(request, updateEmailAccountSchema);
    const account = await getEmailIntelligenceService().updateAccount(
      session.subject,
      accountId,
      payload,
    );
    return noStoreJson({ account, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('email.account.update_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}

export async function DELETE(request: Request, context: RouteContext) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireSession();
    requireEmailOwner(session.subject);
    const { id: accountId } = await context.params;
    await getEmailIntelligenceService().deleteAccount(session.subject, accountId);
    return noStoreJson({ deleted: true, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('email.account.delete_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
