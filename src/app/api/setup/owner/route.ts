import { z } from 'zod';

import { getOwnerService } from '@/lib/modules/account';
import { establishSession } from '@/lib/identity/cookies';
import { RateLimitError, toPublicError } from '@/lib/platform/errors';
import {
  assertSameOrigin,
  clientAddress,
  noStoreJson,
  readJsonBody,
  requestId,
} from '@/lib/platform/http';
import { logger } from '@/lib/platform/logger';
import { createRateLimiter } from '@/lib/platform/rate-limit';

export const dynamic = 'force-dynamic';

const limiter = createRateLimiter({ limit: 5, windowMs: 10 * 60_000 });
const schema = z.object({
  token: z.string().min(32).max(512),
  password: z.string().min(10).max(512),
  username: z.string().trim().min(2).max(80).optional(),
  email: z.email().max(320).optional(),
  displayName: z.string().trim().min(1).max(120).optional(),
});

export async function POST(request: Request) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const decision = limiter.check(clientAddress(request));
    if (!decision.allowed) {
      throw new RateLimitError(Math.max(1, Math.ceil(decision.retryAfterMs / 1000)));
    }
    const payload = await readJsonBody(request, schema);
    const profile = await getOwnerService().enroll(payload);
    const session = await establishSession('member', {
      authMethod: 'owner_account',
      userAgent: request.headers.get('user-agent'),
    });
    logger.info('owner.enrolled', { requestId: id, sessionId: session.sessionId });
    return noStoreJson(
      {
        enrolled: true,
        profile,
        authenticated: true,
        expiresAt: new Date(session.expiresAt).toISOString(),
        requestId: id,
      },
      { status: 201 },
    );
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('owner.enrollment_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
