import 'server-only';

import { cookies } from 'next/headers';

import { getDatabase } from '@/lib/db';
import { ConfigurationError } from '@/lib/platform/errors';
import { getSessionSecret } from '@/lib/platform/env';
import { logger } from '@/lib/platform/logger';

import type { Role } from './roles';
import {
  createSession,
  signSession,
  verifySession,
  SESSION_COOKIE_NAME,
  SESSION_TTL_MS,
  type Session,
} from './session';
import { createSessionRegistry, type AuthMethod } from './session-registry';

export interface SessionCookieOptions {
  httpOnly: true;
  secure: boolean;
  sameSite: 'lax';
  path: '/';
  maxAge: number;
}

export function sessionCookieOptions(
  maxAgeSeconds: number = Math.floor(SESSION_TTL_MS / 1000),
): SessionCookieOptions {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: maxAgeSeconds,
  };
}

/**
 * Verifies the signed cookie *and* the server-side session record. A valid
 * signature alone is not enough: revoked sessions must stop working.
 */
export async function readSession(): Promise<Session | null> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE_NAME)?.value;
  if (!token) return null;

  try {
    const { secret } = getSessionSecret();
    const session = await verifySession(token, secret);
    if (!session) return null;

    const registry = createSessionRegistry(getDatabase());
    const record = registry.findActive(session.sessionId);
    if (!record) return null;
    if (record.subject !== session.subject || record.role !== session.role) {
      logger.warn('session.record_mismatch', { sessionId: session.sessionId });
      return null;
    }

    registry.touch(session.sessionId);
    return session;
  } catch (error) {
    // Fail closed: an unreachable registry must not grant access.
    logger.error('session.read_failed', { error });
    return null;
  }
}

export interface EstablishSessionOptions {
  authMethod: AuthMethod;
  subject?: string;
  userAgent?: string | null;
}

export async function establishSession(
  role: Role,
  options: EstablishSessionOptions,
): Promise<Session> {
  const session = createSession({ role, subject: options.subject ?? 'owner' });
  const { secret, ephemeral } = getSessionSecret();
  const token = await signSession(session, secret);

  if (ephemeral) {
    logger.warn('session.ephemeral_signing_key', {
      detail: 'SESSION_SECRET is not set; sessions end when the process restarts.',
    });
  }

  try {
    createSessionRegistry(getDatabase()).register({
      id: session.sessionId,
      subject: session.subject,
      role: session.role,
      authMethod: options.authMethod,
      createdAt: new Date(session.issuedAt).toISOString(),
      expiresAt: new Date(session.expiresAt).toISOString(),
      userAgent: options.userAgent ?? null,
    });
  } catch (error) {
    logger.error('session.register_failed', { error });
    throw new ConfigurationError('Session storage is unavailable; no session was issued.');
  }

  const store = await cookies();
  store.set(SESSION_COOKIE_NAME, token, sessionCookieOptions());
  return session;
}

/** Revokes the current session server-side, then clears the cookie. */
export async function destroySession(): Promise<boolean> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE_NAME)?.value;
  let revoked = false;

  if (token) {
    try {
      const { secret } = getSessionSecret();
      const session = await verifySession(token, secret);
      if (session) {
        revoked = createSessionRegistry(getDatabase()).revoke(session.sessionId);
      }
    } catch (error) {
      logger.warn('session.revoke_failed', { error });
    }
  }

  store.set(SESSION_COOKIE_NAME, '', { ...sessionCookieOptions(0), maxAge: 0 });
  return revoked;
}
