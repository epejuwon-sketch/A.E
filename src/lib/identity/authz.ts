import { AuthorizationError } from '@/lib/platform/errors';

import type { Role } from './roles';
import type { Session } from './session';

const ROLE_RANK: Record<Role, number> = { member: 1, admin: 2 };

export function hasRole(session: Session | null, required: Role): boolean {
  if (!session) return false;
  return ROLE_RANK[session.role] >= ROLE_RANK[required];
}

export function requireRole(session: Session | null, required: Role): Session {
  if (!session) throw new AuthorizationError('No session present.');
  if (!hasRole(session, required)) {
    throw new AuthorizationError(`Role "${required}" required; session has "${session.role}".`);
  }
  return session;
}

/** The CARAVAN area is a separately authorised administrative surface. */
export function canAccessCaravan(session: Session | null): boolean {
  return hasRole(session, 'admin');
}
