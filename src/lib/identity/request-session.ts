import { AuthenticationError } from '@/lib/platform/errors';

import { readSession } from './cookies';
import type { Session } from './session';

/** Server-side guard for every route that touches owned data. */
export async function requireSession(): Promise<Session> {
  const session = await readSession();
  if (!session) throw new AuthenticationError('A session is required for this resource.');
  return session;
}
