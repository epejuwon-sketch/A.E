import { requireSession } from '@/lib/identity/request-session';
import { getEmailIntelligenceService, requireEmailOwner } from '@/lib/modules/email-intelligence';
import { toPublicError } from '@/lib/platform/errors';
import {
  assertSameOrigin,
  noStoreJson,
  readOptionalJsonBody,
  requestId,
} from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';

import { scanEmailSchema } from '../../../schema';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function POST(request: Request, context: RouteContext) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireSession();
    requireEmailOwner(session.subject);
    const { id: accountId } = await context.params;
    const payload = await readOptionalJsonBody(request, scanEmailSchema);
    const result = await getEmailIntelligenceService().scan(session.subject, accountId, {
      trigger: 'manual',
      ...(payload?.mode ? { mode: payload.mode } : {}),
    });
    return noStoreJson({ ...result, requestId: id }, { status: 202 });
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('email.scan.start_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
