import { z } from 'zod';

import { getOwnerService } from '@/lib/modules/account';
import { listAuthProviders, readPassphraseCredentials } from '@/lib/identity/auth-providers';
import { establishSession } from '@/lib/identity/cookies';
import { verifyPassphrase } from '@/lib/identity/credentials';
import { ConfigurationError, RateLimitError, toPublicError } from '@/lib/platform/errors';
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

// A_E_LOGIN_RATE_LIMIT exists for isolated test environments only; production
// keeps the strict default of five attempts per five minutes per address.
const configuredLoginLimit = Number.parseInt(process.env.A_E_LOGIN_RATE_LIMIT ?? '', 10);
const loginLimiter = createRateLimiter({
  limit:
    Number.isFinite(configuredLoginLimit) && configuredLoginLimit > 0 ? configuredLoginLimit : 5,
  windowMs: 5 * 60_000,
});

const loginBodySchema = z
  .object({
    identifier: z.string().trim().min(1).max(320).optional(),
    password: z.string().min(1).max(512).optional(),
    passphrase: z.string().min(1).max(512).optional(),
  })
  .refine(
    (value) =>
      (value.identifier !== undefined && value.password !== undefined) ||
      value.passphrase !== undefined,
    { message: 'Provide an email or username with a password, or a passphrase.' },
  );

export async function POST(request: Request) {
  const id = requestId(request);

  try {
    assertSameOrigin(request);

    const decision = loginLimiter.check(clientAddress(request));
    if (!decision.allowed) {
      throw new RateLimitError(Math.max(1, Math.ceil(decision.retryAfterMs / 1000)));
    }

    const payload = await readJsonBody(request, loginBodySchema);

    if (payload.identifier && payload.password) {
      const ownerService = getOwnerService();
      await ownerService.ensureProfile();
      const owner = await ownerService.authenticate(payload.identifier, payload.password);
      if (!owner) {
        logger.warn('auth.login_rejected', {
          requestId: id,
          reason: 'invalid_account_credentials',
        });
        return noStoreJson(
          {
            error: { code: 'unauthenticated', message: 'Authentication required.' },
            requestId: id,
          },
          { status: 401 },
        );
      }

      const session = await establishSession('member', {
        authMethod: 'owner_account',
        userAgent: request.headers.get('user-agent'),
      });

      logger.info('auth.login_succeeded', {
        requestId: id,
        role: session.role,
        method: 'owner_account',
        sessionId: session.sessionId,
      });

      return noStoreJson(
        {
          authenticated: true,
          role: session.role,
          account: { displayName: owner.displayName, username: owner.username, role: owner.role },
          expiresAt: new Date(session.expiresAt).toISOString(),
          providers: listAuthProviders().map((provider) => ({
            id: provider.id,
            state: provider.state,
          })),
          requestId: id,
        },
        { status: 201 },
      );
    }

    const { ownerHash, adminHash } = readPassphraseCredentials();
    if (!ownerHash && !adminHash) {
      throw new ConfigurationError('No passphrase credentials are configured.');
    }

    // Both hashes are checked so the response time does not reveal which
    // credential exists. The administrative credential wins if both match.
    const [ownerMatch, adminMatch] = await Promise.all([
      ownerHash ? verifyPassphrase(payload.passphrase!, ownerHash) : Promise.resolve(false),
      adminHash ? verifyPassphrase(payload.passphrase!, adminHash) : Promise.resolve(false),
    ]);

    if (!ownerMatch && !adminMatch) {
      logger.warn('auth.login_rejected', { requestId: id, reason: 'invalid_credentials' });
      return noStoreJson(
        {
          error: { code: 'unauthenticated', message: 'Authentication required.' },
          requestId: id,
        },
        { status: 401 },
      );
    }

    const role = adminMatch ? 'admin' : 'member';
    const session = await establishSession(role, {
      authMethod: role === 'admin' ? 'admin_passphrase' : 'owner_passphrase',
      userAgent: request.headers.get('user-agent'),
    });

    logger.info('auth.login_succeeded', {
      requestId: id,
      role: session.role,
      sessionId: session.sessionId,
    });

    return noStoreJson(
      {
        authenticated: true,
        role: session.role,
        expiresAt: new Date(session.expiresAt).toISOString(),
        providers: listAuthProviders().map((provider) => ({
          id: provider.id,
          state: provider.state,
        })),
        requestId: id,
      },
      { status: 201 },
    );
  } catch (error) {
    const { status, body } = toPublicError(error);
    if (status >= 500) logger.error('auth.login_failed', { requestId: id, error });
    return noStoreJson({ ...body, requestId: id }, { status });
  }
}
