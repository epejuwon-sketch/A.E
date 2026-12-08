import 'server-only';

import { cookies } from 'next/headers';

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

export async function readSession(): Promise<Session | null> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE_NAME)?.value;
  if (!token) return null;

  try {
    const { secret } = getSessionSecret();
    return await verifySession(token, secret);
  } catch (error) {
    logger.warn('session.read_failed', { error });
    return null;
  }
}

export async function establishSession(role: Role): Promise<Session> {
  const session = createSession({ role });
  const { secret, ephemeral } = getSessionSecret();
  const token = await signSession(session, secret);

  if (ephemeral) {
    logger.warn('session.ephemeral_signing_key', {
      detail: 'SESSION_SECRET is not set; sessions end when the process restarts.',
    });
  }

  const store = await cookies();
  store.set(SESSION_COOKIE_NAME, token, sessionCookieOptions());
  return session;
}

export async function destroySession(): Promise<void> {
  const store = await cookies();
  store.set(SESSION_COOKIE_NAME, '', { ...sessionCookieOptions(0), maxAge: 0 });
}
