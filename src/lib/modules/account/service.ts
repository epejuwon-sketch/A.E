import { randomBytes, timingSafeEqual } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';

import { getDatabase } from '@/lib/db';
import { hashPassphrase, verifyPassphrase } from '@/lib/identity/credentials';
import type { Session } from '@/lib/identity/session';
import { createSessionRegistry } from '@/lib/identity/session-registry';
import { createEnvelope, WATERFLOW_TOPICS, waterflow } from '@/lib/modules/waterflow';
import { AuthorizationError, ConflictError, ValidationError } from '@/lib/platform/errors';
import { logger } from '@/lib/platform/logger';

import {
  createOwnerRepository,
  getOwnerRepository,
  normalizeEmail,
  normalizeUsername,
  type OwnerRepository,
} from './repository';
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  DEFAULT_SECURITY_PREFERENCES,
  OWNER_ID,
  type AccountEvent,
  type DateFormat,
  type NotificationPreferences,
  type OwnerBootstrapStatus,
  type OwnerProfile,
  type OwnerProfileRecord,
  type OwnerProfileUpdate,
  type OwnerSessionView,
  type SecurityPreferences,
  type TimeFormat,
} from './types';

const USERNAME_PATTERN = /^[\p{L}\p{N} ._-]+$/u;
const AVATAR_PATTERN = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;
const MAX_AVATAR_BYTES = 1_500_000;
const DATE_FORMATS: readonly DateFormat[] = ['auto', 'iso', 'dmy', 'mdy'];
const TIME_FORMATS: readonly TimeFormat[] = ['auto', '12h', '24h'];

export interface OwnerServiceOptions {
  db?: DatabaseSync;
  repository?: OwnerRepository;
  env?: NodeJS.ProcessEnv;
  now?: () => string;
}

export interface OwnerService {
  bootstrapStatus(): Promise<OwnerBootstrapStatus>;
  ensureProfile(): Promise<OwnerProfileRecord | null>;
  getProfile(): Promise<OwnerProfile | null>;
  enroll(input: {
    token: string;
    username?: string;
    email?: string;
    password: string;
    displayName?: string;
  }): Promise<OwnerProfile>;
  authenticate(identifier: string, password: string): Promise<OwnerProfile | null>;
  updateProfile(input: OwnerProfileUpdate): Promise<OwnerProfile>;
  changePassword(
    currentPassword: string,
    newPassword: string,
    sessionId: string,
  ): Promise<{ revokedSessions: number }>;
  sessions(sessionId: string): Promise<OwnerSessionView[]>;
  revokeSession(sessionId: string, currentSessionId: string): Promise<boolean>;
  activity(limit?: number): Promise<AccountEvent[]>;
  recordEvent(
    eventType: string,
    outcome: AccountEvent['outcome'],
    metadata?: Record<string, unknown>,
    requestId?: string | null,
  ): Promise<void>;
}

function publicProfile(record: OwnerProfileRecord): OwnerProfile {
  return {
    ownerId: record.ownerId,
    username: record.username,
    email: record.email,
    displayName: record.displayName,
    preferredName: record.preferredName,
    avatarDataUrl: record.avatarDataUrl,
    timeZone: record.timeZone,
    language: record.language,
    dateFormat: record.dateFormat,
    timeFormat: record.timeFormat,
    notificationPreferences: record.notificationPreferences,
    securityPreferences: record.securityPreferences,
    role: record.role,
    status: record.status,
    hasPassword: Boolean(record.passwordHash),
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    lastLoginAt: record.lastLoginAt,
    passwordChangedAt: record.passwordChangedAt,
  };
}

function validateUsername(value: string): string {
  const trimmed = value.trim().replace(/\s+/g, ' ');
  if (trimmed.length < 2 || trimmed.length > 80 || !USERNAME_PATTERN.test(trimmed)) {
    throw new ValidationError(
      'Username must be 2–80 characters and use letters, numbers, spaces, dots, hyphens or underscores.',
    );
  }
  return trimmed;
}

function validateEmail(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length > 320 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
    throw new ValidationError('Enter a valid email address.');
  }
  return trimmed;
}

function validateTimeZone(value: string): string {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value }).format(new Date());
    return value;
  } catch {
    throw new ValidationError('Enter a valid IANA time zone, such as Africa/Lagos.');
  }
}

function validateLanguage(value: string): string {
  try {
    const display = new Intl.DisplayNames(['en'], { type: 'language' }).of(value);
    if (!display) throw new RangeError('unknown language');
    return value;
  } catch {
    throw new ValidationError('Enter a valid language tag, such as en or fr.');
  }
}

function validateAvatar(value: string | null): string | null {
  if (!value) return null;
  if (value.length > MAX_AVATAR_BYTES || !AVATAR_PATTERN.test(value)) {
    throw new ValidationError('Profile image must be a PNG, JPEG or WebP under 1.5 MB.');
  }
  return value;
}

function mergeNotifications(
  current: NotificationPreferences,
  patch: Partial<NotificationPreferences> | undefined,
): NotificationPreferences {
  const next = { ...current, ...DEFAULT_NOTIFICATION_PREFERENCES, ...patch };
  for (const [key, value] of Object.entries(next)) {
    if (typeof value !== 'boolean') {
      throw new ValidationError(`Invalid notification preference: ${key}.`);
    }
  }
  return next;
}

function mergeSecurity(
  current: SecurityPreferences,
  patch: Partial<SecurityPreferences> | undefined,
): SecurityPreferences {
  const next = { ...current, ...DEFAULT_SECURITY_PREFERENCES, ...patch };
  for (const [key, value] of Object.entries(next)) {
    if (typeof value !== 'boolean')
      throw new ValidationError(`Invalid security preference: ${key}.`);
  }
  return next;
}

function tokenMatches(provided: string, expected: string | undefined): boolean {
  if (!expected || expected.length < 32 || provided.length !== expected.length) return false;
  return timingSafeEqual(Buffer.from(provided), Buffer.from(expected));
}

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Error && /UNIQUE constraint failed/i.test(error.message);
}

let dummyHash: Promise<string> | null = null;
function getDummyHash(): Promise<string> {
  dummyHash ??= hashPassphrase(randomBytes(32).toString('base64url'));
  return dummyHash;
}

export function createOwnerService(options: OwnerServiceOptions = {}): OwnerService {
  const db = options.db ?? getDatabase();
  const repository = options.repository ?? createOwnerRepository({ db });
  const env = options.env ?? process.env;
  const now = options.now ?? (() => new Date().toISOString());
  const registry = createSessionRegistry(db);

  async function record(
    eventType: string,
    outcome: AccountEvent['outcome'],
    metadata: Record<string, unknown> = {},
    requestId: string | null = null,
  ): Promise<void> {
    await repository.recordEvent(OWNER_ID, eventType, outcome, metadata, requestId);
  }

  async function emit(
    topic: (typeof WATERFLOW_TOPICS)[keyof typeof WATERFLOW_TOPICS],
    payload: Record<string, unknown>,
  ): Promise<void> {
    try {
      await waterflow.publish(createEnvelope(topic, 'account', payload));
    } catch (error) {
      logger.warn('account.waterflow_publish_failed', { topic, error });
    }
  }

  async function bootstrapStatus(): Promise<OwnerBootstrapStatus> {
    const owner = await repository.get(OWNER_ID);
    return {
      ownerExists: Boolean(owner),
      status: owner?.status ?? null,
      enrollmentRequired: !owner || owner.status === 'pending_enrollment',
      bootstrapTokenConfigured: Boolean(env.A_E_OWNER_BOOTSTRAP_TOKEN),
      usernamePrefill: owner?.username ?? env.A_E_OWNER_USERNAME?.trim() ?? null,
      emailPrefill: owner?.email ?? env.A_E_OWNER_EMAIL?.trim() ?? null,
      displayNamePrefill:
        owner?.displayName ??
        env.A_E_OWNER_DISPLAY_NAME?.trim() ??
        env.A_E_OWNER_USERNAME?.trim() ??
        null,
    };
  }

  async function ensureProfile(): Promise<OwnerProfileRecord | null> {
    const existing = await repository.get(OWNER_ID);
    if (existing) return existing;

    const username = env.A_E_OWNER_USERNAME?.trim();
    const email = env.A_E_OWNER_EMAIL?.trim();
    if (!username || !email) return null;

    const timestamp = now();
    const recordInput: OwnerProfileRecord = {
      ownerId: OWNER_ID,
      username,
      usernameNormalized: normalizeUsername(username),
      email,
      emailNormalized: normalizeEmail(email),
      displayName: env.A_E_OWNER_DISPLAY_NAME?.trim() || username,
      preferredName: env.A_E_OWNER_PREFERRED_NAME?.trim() || null,
      avatarDataUrl: null,
      timeZone: env.A_E_OWNER_TIME_ZONE?.trim() || 'UTC',
      language: env.A_E_OWNER_LANGUAGE?.trim() || 'en',
      dateFormat: 'auto',
      timeFormat: 'auto',
      notificationPreferences: { ...DEFAULT_NOTIFICATION_PREFERENCES },
      securityPreferences: { ...DEFAULT_SECURITY_PREFERENCES },
      passwordHash: null,
      role: 'owner',
      status: 'pending_enrollment',
      createdAt: timestamp,
      updatedAt: timestamp,
      lastLoginAt: null,
      passwordChangedAt: null,
    };

    try {
      const created = await repository.create(recordInput);
      await record('owner.bootstrap_created', 'info', { username: created.username });
      return created;
    } catch (error) {
      if (isUniqueViolation(error)) {
        const raced = await repository.get(OWNER_ID);
        if (raced) return raced;
      }
      throw error;
    }
  }

  return {
    bootstrapStatus,

    ensureProfile,

    async getProfile() {
      const record = await repository.get(OWNER_ID);
      return record ? publicProfile(record) : null;
    },

    async enroll(input) {
      if (!tokenMatches(input.token, env.A_E_OWNER_BOOTSTRAP_TOKEN)) {
        await record('owner.enrollment_denied', 'denied', { reason: 'invalid_bootstrap_token' });
        throw new AuthorizationError('The owner bootstrap token is invalid or not configured.');
      }

      const configuredUsername = input.username?.trim() || env.A_E_OWNER_USERNAME?.trim();
      const configuredEmail = input.email?.trim() || env.A_E_OWNER_EMAIL?.trim();
      if (!configuredUsername || !configuredEmail) {
        throw new ValidationError(
          'Set A_E_OWNER_USERNAME and A_E_OWNER_EMAIL, or enter a username and email during enrollment.',
        );
      }
      const username = validateUsername(configuredUsername);
      const email = validateEmail(configuredEmail);
      const displayName = (input.displayName?.trim() || username).slice(0, 120);
      if (input.password.length < 10 || input.password.length > 512) {
        throw new ValidationError('Password must be 10–512 characters.');
      }

      let owner = await repository.get(OWNER_ID);
      if (owner?.status === 'suspended') {
        throw new AuthorizationError('The owner account is suspended.');
      }
      if (owner?.status === 'active' && owner.passwordHash) {
        throw new ConflictError('Owner enrollment is already complete.');
      }

      const timestamp = now();
      const passwordHash = await hashPassphrase(input.password);

      if (!owner) {
        owner = {
          ownerId: OWNER_ID,
          username,
          usernameNormalized: normalizeUsername(username),
          email,
          emailNormalized: normalizeEmail(email),
          displayName,
          preferredName: null,
          avatarDataUrl: null,
          timeZone: env.A_E_OWNER_TIME_ZONE?.trim() || 'UTC',
          language: env.A_E_OWNER_LANGUAGE?.trim() || 'en',
          dateFormat: 'auto',
          timeFormat: 'auto',
          notificationPreferences: { ...DEFAULT_NOTIFICATION_PREFERENCES },
          securityPreferences: { ...DEFAULT_SECURITY_PREFERENCES },
          passwordHash,
          role: 'owner',
          status: 'active',
          createdAt: timestamp,
          updatedAt: timestamp,
          lastLoginAt: null,
          passwordChangedAt: timestamp,
        };
        try {
          owner = await repository.create(owner);
        } catch (error) {
          if (isUniqueViolation(error)) {
            throw new ConflictError('That username or email is already registered.');
          }
          throw error;
        }
      } else {
        owner = {
          ...owner,
          username,
          usernameNormalized: normalizeUsername(username),
          email,
          emailNormalized: normalizeEmail(email),
          displayName,
          passwordHash,
          status: 'active',
          updatedAt: timestamp,
          passwordChangedAt: timestamp,
        };
        try {
          owner = await repository.save(owner);
        } catch (error) {
          if (isUniqueViolation(error)) {
            throw new ConflictError('That username or email is already registered.');
          }
          throw error;
        }
      }

      await record('owner.enrolled', 'success');
      await emit(WATERFLOW_TOPICS.ownerEnrolled, { status: 'active' });
      return publicProfile(owner);
    },

    async authenticate(identifier, password) {
      const candidate = await repository.findByIdentifier(identifier);
      const hash = candidate?.passwordHash ?? (await getDummyHash());
      const valid = await verifyPassphrase(password, hash);
      if (!candidate || !valid) {
        await record('account.login_failed', 'failure', { reason: 'invalid_credentials' });
        return null;
      }
      if (candidate.status !== 'active') {
        await record('account.login_failed', 'failure', { reason: 'enrollment_required' });
        return null;
      }

      const timestamp = now();
      const updated = await repository.save({ ...candidate, lastLoginAt: timestamp });
      await record('account.login_succeeded', 'success');
      await emit(WATERFLOW_TOPICS.accountLoginSucceeded, { method: 'owner_account' });
      return publicProfile(updated);
    },

    async updateProfile(input) {
      const current = await repository.get(OWNER_ID);
      if (!current) throw new ValidationError('No owner profile is bootstrapped.');
      if (current.status !== 'active') {
        throw new ConflictError('Complete owner enrollment before changing the profile.');
      }

      const changingIdentity =
        (input.username !== undefined &&
          normalizeUsername(input.username) !== current.usernameNormalized) ||
        (input.email !== undefined && normalizeEmail(input.email) !== current.emailNormalized);

      if (changingIdentity) {
        if (!input.currentPassword || !current.passwordHash) {
          throw new AuthorizationError('Re-enter your password to change the username or email.');
        }
        const valid = await verifyPassphrase(input.currentPassword, current.passwordHash);
        if (!valid) throw new AuthorizationError('The current password is incorrect.');
      }

      const next: OwnerProfileRecord = {
        ...current,
        username: input.username ? validateUsername(input.username) : current.username,
        email: input.email ? validateEmail(input.email) : current.email,
        displayName: input.displayName?.trim() || current.displayName,
        preferredName:
          input.preferredName === undefined
            ? current.preferredName
            : input.preferredName?.trim() || null,
        avatarDataUrl:
          input.avatarDataUrl === undefined
            ? current.avatarDataUrl
            : validateAvatar(input.avatarDataUrl),
        timeZone: input.timeZone ? validateTimeZone(input.timeZone) : current.timeZone,
        language: input.language ? validateLanguage(input.language) : current.language,
        dateFormat: input.dateFormat ?? current.dateFormat,
        timeFormat: input.timeFormat ?? current.timeFormat,
        notificationPreferences: mergeNotifications(
          current.notificationPreferences,
          input.notificationPreferences,
        ),
        securityPreferences: mergeSecurity(current.securityPreferences, input.securityPreferences),
        updatedAt: now(),
      };
      next.usernameNormalized = normalizeUsername(next.username);
      next.emailNormalized = normalizeEmail(next.email);
      if (!DATE_FORMATS.includes(next.dateFormat) || !TIME_FORMATS.includes(next.timeFormat)) {
        throw new ValidationError('Choose a supported date and time format.');
      }
      if (next.displayName.length > 120) throw new ValidationError('Display name is too long.');

      let saved: OwnerProfileRecord;
      try {
        saved = await repository.save(next);
      } catch (error) {
        if (isUniqueViolation(error)) {
          throw new ConflictError('That username or email is already registered.');
        }
        throw error;
      }

      const changed = Object.keys(input).filter((key) => key !== 'currentPassword');
      await record('account.profile_updated', 'success', { changed });
      await emit(WATERFLOW_TOPICS.accountProfileUpdated, { changed });
      return publicProfile(saved);
    },

    async changePassword(currentPassword, newPassword, sessionId) {
      const current = await repository.get(OWNER_ID);
      if (!current?.passwordHash || current.status !== 'active') {
        throw new ConflictError('Complete owner enrollment before changing the password.');
      }
      if (!(await verifyPassphrase(currentPassword, current.passwordHash))) {
        await record('account.password_change_failed', 'failure', { reason: 'invalid_password' });
        throw new AuthorizationError('The current password is incorrect.');
      }
      if (newPassword.length < 10 || newPassword.length > 512) {
        throw new ValidationError('New password must be 10–512 characters.');
      }
      if (newPassword === currentPassword) {
        throw new ValidationError('Choose a password different from the current password.');
      }

      const timestamp = now();
      await repository.save({
        ...current,
        passwordHash: await hashPassphrase(newPassword),
        passwordChangedAt: timestamp,
        updatedAt: timestamp,
      });
      const revokedSessions = registry.revokeAllForSubjectExcept(OWNER_ID, sessionId);
      await record('account.password_changed', 'success', { revokedSessions });
      await emit(WATERFLOW_TOPICS.accountPasswordChanged, { revokedSessions });
      return { revokedSessions };
    },

    sessions(sessionId) {
      return Promise.resolve(
        registry.listActiveForSubject(OWNER_ID).map((session) => ({
          id: session.id,
          role: session.role,
          authMethod: session.authMethod,
          createdAt: session.createdAt,
          expiresAt: session.expiresAt,
          lastSeenAt: session.lastSeenAt,
          userAgent: session.userAgent,
          current: session.id === sessionId,
        })),
      );
    },

    async revokeSession(sessionId, currentSessionId) {
      if (sessionId === currentSessionId) {
        throw new ValidationError('Use sign out to end the current session.');
      }
      const revoked = registry.revokeForSubject(sessionId, OWNER_ID);
      if (revoked) {
        await record('account.session_revoked', 'success');
        await emit(WATERFLOW_TOPICS.accountSessionRevoked, {});
      }
      return revoked;
    },

    async activity(limit) {
      return repository.listEvents(OWNER_ID, limit);
    },

    async recordEvent(eventType, outcome, metadata = {}, requestId = null) {
      await record(eventType, outcome, metadata, requestId);
    },
  };
}

let service: OwnerService | null = null;

export function getOwnerService(): OwnerService {
  service ??= createOwnerService({ repository: getOwnerRepository() });
  return service;
}

export function resetOwnerServiceForTests(): void {
  service = null;
}

export function requireOwnerSession(session: Session): void {
  if (session.subject !== OWNER_ID) {
    void getOwnerService()
      .recordEvent('vigil.security.event', 'denied', {
        eventType: 'vigil.authorization.denied',
        category: 'authorization',
        severity: 'medium',
        sourceModule: 'account',
        actor: session.subject,
        role: session.role,
        outcome: 'denied',
        resourceType: 'owner_area',
        resourceId: 'owner',
        summary: 'Owner-only authorization was denied.',
      })
      .catch(() => undefined);
    throw new AuthorizationError('Owner account required.');
  }
}
