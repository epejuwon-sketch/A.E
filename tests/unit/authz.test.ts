// @vitest-environment node
import { describe, expect, it } from 'vitest';

import { canAccessCaravan, hasRole, requireRole } from '@/lib/identity/authz';
import { createSession } from '@/lib/identity/session';
import { AuthorizationError } from '@/lib/platform/errors';

const member = createSession({ role: 'member' });
const admin = createSession({ role: 'admin' });

describe('authorisation', () => {
  it('lets administrators satisfy member requirements', () => {
    expect(hasRole(admin, 'member')).toBe(true);
    expect(hasRole(admin, 'admin')).toBe(true);
  });

  it('does not let members satisfy administrative requirements', () => {
    expect(hasRole(member, 'admin')).toBe(false);
    expect(canAccessCaravan(member)).toBe(false);
    expect(canAccessCaravan(admin)).toBe(true);
  });

  it('denies anonymous access to CARAVAN', () => {
    expect(canAccessCaravan(null)).toBe(false);
    expect(hasRole(null, 'member')).toBe(false);
  });

  it('throws for missing or insufficient sessions', () => {
    expect(() => requireRole(null, 'member')).toThrow(AuthorizationError);
    expect(() => requireRole(member, 'admin')).toThrow(AuthorizationError);
    expect(requireRole(admin, 'admin')).toBe(admin);
  });
});
