// @vitest-environment node
import type { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { openDatabase, runMigrations } from '@/lib/db';
import {
  createOwnerRepository,
  createOwnerService,
  OWNER_ID,
  type OwnerRepository,
  type OwnerService,
} from '@/lib/modules/account';
import { createSessionRegistry } from '@/lib/identity/session-registry';
import { AuthorizationError } from '@/lib/platform/errors';

const TOKEN = 'owner-bootstrap-token-with-more-than-32-characters';
const ENV = {
  A_E_OWNER_USERNAME: 'Epemolu',
  A_E_OWNER_EMAIL: 'owner@example.test',
  A_E_OWNER_DISPLAY_NAME: 'Epemolu Adefolajuwon',
  A_E_OWNER_BOOTSTRAP_TOKEN: TOKEN,
  A_E_OWNER_TIME_ZONE: 'Africa/Lagos',
  A_E_OWNER_LANGUAGE: 'en',
} as unknown as NodeJS.ProcessEnv;

let db: DatabaseSync;
let repository: OwnerRepository;
let service: OwnerService;
let tick: number;

beforeEach(() => {
  db = openDatabase(':memory:');
  runMigrations(db);
  tick = 0;
  const now = () => new Date(Date.UTC(2026, 0, 1, 0, 0, tick++)).toISOString();
  repository = createOwnerRepository({ db, now, generateId: () => `event-${tick}` });
  service = createOwnerService({ db, repository, env: ENV, now });
});

afterEach(() => {
  db.close();
});

describe('owner account bootstrap', () => {
  it('reports enrollment required without inventing an owner', async () => {
    await expect(service.bootstrapStatus()).resolves.toMatchObject({
      ownerExists: false,
      status: null,
      enrollmentRequired: true,
      bootstrapTokenConfigured: true,
    });
  });

  it('bootstraps a pending profile from the server identity', async () => {
    const created = await service.ensureProfile();

    expect(created).toMatchObject({
      ownerId: OWNER_ID,
      username: 'Epemolu',
      email: 'owner@example.test',
      status: 'pending_enrollment',
      passwordHash: null,
      timeZone: 'Africa/Lagos',
    });
    await expect(service.bootstrapStatus()).resolves.toMatchObject({
      ownerExists: true,
      enrollmentRequired: true,
    });
  });

  it('rejects an invalid bootstrap token and records the denial', async () => {
    await expect(
      service.enroll({
        token: 'x'.repeat(TOKEN.length),
        password: 'a sufficiently long password',
      }),
    ).rejects.toBeInstanceOf(AuthorizationError);

    const events = await service.activity();
    expect(events.some((event) => event.eventType === 'owner.enrollment_denied')).toBe(true);
  });

  it('enrolls an active owner without returning a password hash', async () => {
    await service.ensureProfile();
    const profile = await service.enroll({
      token: TOKEN,
      password: 'a sufficiently long password',
    });

    expect(profile).toMatchObject({
      status: 'active',
      hasPassword: true,
      role: 'owner',
    });
    expect(profile).not.toHaveProperty('passwordHash');
    expect(profile).not.toHaveProperty('emailNormalized');
  });
});

describe('owner account sign-in and profile', () => {
  beforeEach(async () => {
    await service.ensureProfile();
    await service.enroll({ token: TOKEN, password: 'a sufficiently long password' });
  });

  it('authenticates by email or username and rejects the wrong password', async () => {
    await expect(
      service.authenticate('owner@example.test', 'a sufficiently long password'),
    ).resolves.toMatchObject({ status: 'active' });
    await expect(service.authenticate('epemolu', 'wrong password')).resolves.toBeNull();
  });

  it('requires the current password before changing the login email', async () => {
    await expect(service.updateProfile({ email: 'changed@example.test' })).rejects.toBeInstanceOf(
      AuthorizationError,
    );

    await expect(
      service.updateProfile({
        email: 'changed@example.test',
        currentPassword: 'a sufficiently long password',
      }),
    ).resolves.toMatchObject({ email: 'changed@example.test' });
  });

  it('updates preferences and validates the time zone', async () => {
    await expect(
      service.updateProfile({
        displayName: 'Epemolu A.',
        preferredName: 'Epemolu',
        timeZone: 'Not/AZone',
      }),
    ).rejects.toThrow(/time zone/i);

    const updated = await service.updateProfile({
      displayName: 'Epemolu A.',
      preferredName: 'Epemolu',
      timeZone: 'Europe/London',
      notificationPreferences: { weeklyDigest: true },
    });
    expect(updated).toMatchObject({
      displayName: 'Epemolu A.',
      preferredName: 'Epemolu',
      timeZone: 'Europe/London',
    });
    expect(updated.notificationPreferences.weeklyDigest).toBe(true);
    expect(updated.notificationPreferences.securityAlerts).toBe(true);
  });

  it('accepts a small avatar and rejects an oversized one', async () => {
    const updated = await service.updateProfile({
      avatarDataUrl: 'data:image/png;base64,aGVsbG8=',
    });
    expect(updated.avatarDataUrl).toBe('data:image/png;base64,aGVsbG8=');

    await expect(
      service.updateProfile({
        avatarDataUrl: `data:image/png;base64,${'A'.repeat(1_500_001)}`,
      }),
    ).rejects.toThrow(/1.5 MB/);
  });

  it('revokes other owner sessions after a password change', async () => {
    const registry = createSessionRegistry(db);
    const now = new Date();
    const future = new Date(now.getTime() + 60 * 60_000);
    for (const id of ['current-session', 'other-session']) {
      registry.register({
        id,
        subject: OWNER_ID,
        role: 'member',
        authMethod: 'owner_account',
        createdAt: now.toISOString(),
        expiresAt: future.toISOString(),
      });
    }

    const result = await service.changePassword(
      'a sufficiently long password',
      'a different long password',
      'current-session',
    );

    expect(result.revokedSessions).toBe(1);
    expect(registry.findActive('current-session')).not.toBeNull();
    expect(registry.findActive('other-session')).toBeNull();
  });

  it('lists only owner sessions and records activity', async () => {
    const registry = createSessionRegistry(db);
    const now = new Date();
    const future = new Date(now.getTime() + 60 * 60_000);
    registry.register({
      id: 'owner-session',
      subject: OWNER_ID,
      role: 'member',
      authMethod: 'owner_account',
      createdAt: now.toISOString(),
      expiresAt: future.toISOString(),
    });
    registry.register({
      id: 'other-session',
      subject: 'someone-else',
      role: 'member',
      authMethod: 'development',
      createdAt: now.toISOString(),
      expiresAt: future.toISOString(),
    });

    const sessions = await service.sessions('owner-session');
    expect(sessions.map((session) => session.id)).toEqual(['owner-session']);
    expect(sessions[0]?.current).toBe(true);

    const events = await service.activity();
    expect(events.some((event) => event.eventType === 'owner.enrolled')).toBe(true);
  });
});
