import { z } from 'zod';

import { destroySession, establishSession, readSession } from '@/lib/identity/cookies';
import { getEnvStatus, getServerEnv } from '@/lib/platform/env';
import { AuthorizationError, RateLimitError, toPublicError } from '@/lib/platform/errors';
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

const createLimiter = createRateLimiter({ limit: 10, windowMs: 60_000 });
const createBodySchema = z.object({
  role: z.enum(['member', 'admin']).default('member'),
});

export async function GET() {
  const session = await readSession();
  const env = getEnvStatus();

  return noStoreJson({
    authenticated: Boolean(session),
    role: session?.role ?? null,
    expiresAt: session ? new Date(session.expiresAt).toISOString() : null,
    devSessionEnabled: env.capabilities.devSession,
  });
}

export async function POST(request: Request) {
  const id = requestId(request);

  try {
    assertSameOrigin(request);

    const env = getEnvStatus();
    if (!env.capabilities.devSession) {
      throw new AuthorizationError('Development sessions are disabled.');
    }

    const decision = createLimiter.check(clientAddress(request));
    if (!decision.allowed) {
      throw new RateLimitError(Math.max(1, Math.ceil(decision.retryAfterMs / 1000)));
    }

    const payload = await readJsonBody(request, createBodySchema);
    if (payload.role === 'admin' && !getServerEnv().A_E_DEV_SESSION_ADMIN) {
      throw new AuthorizationError('Administrative development sessions are disabled.');
    }

    const session = await establishSession(payload.role, {
      authMethod: 'development',
      userAgent: request.headers.get('user-agent'),
    });
    logger.info('session.created', {
      requestId: id,
      role: session.role,
      sessionId: session.sessionId,
    });

    return noStoreJson(
      {
        authenticated: true,
        role: session.role,
        expiresAt: new Date(session.expiresAt).toISOString(),
        requestId: id,
      },
      { status: 201 },
    );
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) {
      logger.error('session.create_failed', { requestId: id, error });
    } else {
      logger.warn('session.create_rejected', { requestId: id, status });
    }
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}

export async function DELETE(request: Request) {
  const id = requestId(request);

  try {
    assertSameOrigin(request);
    await destroySession();
    logger.info('session.destroyed', { requestId: id });
    return noStoreJson({ authenticated: false, requestId: id });
  } catch (error) {
    const { status, body } = toPublicError(error);
    logger.warn('session.destroy_rejected', { requestId: id, status });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
