// @vitest-environment node
import type { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { openDatabase, runMigrations } from '@/lib/db';
import { createSessionRegistry, type SessionRegistry } from '@/lib/identity/session-registry';

const HOUR = 60 * 60 * 1000;

let db: DatabaseSync;
let registry: SessionRegistry;
let clock: Date;

beforeEach(() => {
  db = openDatabase(':memory:');
  runMigrations(db);
  registry = createSessionRegistry(db);
  clock = new Date('2026-03-01T09:00:00.000Z');
});

afterEach(() => {
  db.close();
});

function register(id: string, overrides: Partial<Parameters<SessionRegistry['register']>[0]> = {}) {
  registry.register({
    id,
    subject: 'owner',
    role: 'member',
    authMethod: 'owner_passphrase',
    createdAt: clock.toISOString(),
    expiresAt: new Date(clock.getTime() + 7 * 24 * HOUR).toISOString(),
    ...overrides,
  });
}

describe('session registry', () => {
  it('registers and finds an active session', () => {
    register('session-1');

    const record = registry.findActive('session-1', clock);
    expect(record).toMatchObject({
      id: 'session-1',
      subject: 'owner',
      role: 'member',
      authMethod: 'owner_passphrase',
      revokedAt: null,
    });
  });

  it('rejects unknown sessions', () => {
    expect(registry.findActive('missing', clock)).toBeNull();
  });

  it('rejects an expired session', () => {
    register('session-1', {
      expiresAt: new Date(clock.getTime() + HOUR).toISOString(),
    });

    expect(registry.findActive('session-1', new Date(clock.getTime() + 2 * HOUR))).toBeNull();
  });

  it('revokes a session and reports it as inactive', () => {
    register('session-1');

    expect(registry.revoke('session-1', clock)).toBe(true);
    expect(registry.findActive('session-1', clock)).toBeNull();
    expect(registry.revoke('session-1', clock)).toBe(false);
  });

  it('revokes every session for a subject', () => {
    register('session-1');
    register('session-2');
    register('session-3', { subject: 'other' });

    expect(registry.revokeAllForSubject('owner', clock)).toBe(2);
    expect(registry.findActive('session-1', clock)).toBeNull();
    expect(registry.findActive('session-2', clock)).toBeNull();
    expect(registry.findActive('session-3', clock)).not.toBeNull();
  });

  it('counts active sessions per subject', () => {
    register('session-1');
    register('session-2');
    registry.revoke('session-2', clock);

    expect(registry.countActiveForSubject('owner', clock)).toBe(1);
  });

  it('updates last-seen at most once per minute', () => {
    register('session-1');

    const later = new Date(clock.getTime() + 5_000);
    registry.touch('session-1', later);
    const firstTouch = registry.findActive('session-1', later)?.lastSeenAt;

    const muchLater = new Date(clock.getTime() + 120_000);
    registry.touch('session-1', muchLater);
    const secondTouch = registry.findActive('session-1', muchLater)?.lastSeenAt;

    expect(firstTouch).toBe(clock.toISOString());
    expect(secondTouch).toBe(muchLater.toISOString());
  });

  it('purges expired and revoked rows', () => {
    register('active');
    register('expired', { expiresAt: new Date(clock.getTime() - HOUR).toISOString() });
    register('revoked');
    registry.revoke('revoked', clock);

    expect(registry.purgeExpired(clock)).toBe(2);
    expect(registry.findActive('active', clock)).not.toBeNull();
  });
});
