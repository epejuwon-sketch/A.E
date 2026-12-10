/* eslint-disable @typescript-eslint/require-await -- node:sqlite is synchronous; the repository contract stays Promise-based for future stores. */
import type { DatabaseSync } from 'node:sqlite';

import { getDatabase } from '@/lib/db';

import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  DEFAULT_SECURITY_PREFERENCES,
  type AccountEvent,
  type DateFormat,
  type NotificationPreferences,
  type OwnerAccountStatus,
  type OwnerProfileRecord,
  type OwnerRole,
  type SecurityPreferences,
  type TimeFormat,
} from './types';

interface OwnerRow {
  owner_id: string;
  username: string;
  username_normalized: string;
  email: string;
  email_normalized: string;
  display_name: string;
  preferred_name: string | null;
  avatar_data_url: string | null;
  time_zone: string;
  language: string;
  date_format: DateFormat;
  time_format: TimeFormat;
  notification_preferences_json: string;
  security_preferences_json: string;
  password_hash: string | null;
  role: OwnerRole;
  status: OwnerAccountStatus;
  created_at: string;
  updated_at: string;
  last_login_at: string | null;
  password_changed_at: string | null;
}

interface EventRow {
  id: string;
  event_type: string;
  outcome: AccountEvent['outcome'];
  request_id: string | null;
  metadata_json: string;
  created_at: string;
}

function parseObject<T extends object>(value: string, fallback: T): T {
  try {
    const parsed: unknown = JSON.parse(value);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as T)
      : fallback;
  } catch {
    return fallback;
  }
}

export function normalizeUsername(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

function toRecord(row: OwnerRow): OwnerProfileRecord {
  return {
    ownerId: row.owner_id,
    username: row.username,
    usernameNormalized: row.username_normalized,
    email: row.email,
    emailNormalized: row.email_normalized,
    displayName: row.display_name,
    preferredName: row.preferred_name,
    avatarDataUrl: row.avatar_data_url,
    timeZone: row.time_zone,
    language: row.language,
    dateFormat: row.date_format,
    timeFormat: row.time_format,
    notificationPreferences: {
      ...DEFAULT_NOTIFICATION_PREFERENCES,
      ...parseObject<Partial<NotificationPreferences>>(row.notification_preferences_json, {}),
    },
    securityPreferences: {
      ...DEFAULT_SECURITY_PREFERENCES,
      ...parseObject<Partial<SecurityPreferences>>(row.security_preferences_json, {}),
    },
    passwordHash: row.password_hash,
    role: row.role,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lastLoginAt: row.last_login_at,
    passwordChangedAt: row.password_changed_at,
  };
}

function toEvent(row: EventRow): AccountEvent {
  return {
    id: row.id,
    eventType: row.event_type,
    outcome: row.outcome,
    requestId: row.request_id,
    metadata: parseObject<Record<string, unknown>>(row.metadata_json, {}),
    createdAt: row.created_at,
  };
}

export interface OwnerRepository {
  get(ownerId: string): Promise<OwnerProfileRecord | null>;
  findByIdentifier(identifier: string): Promise<OwnerProfileRecord | null>;
  create(record: OwnerProfileRecord): Promise<OwnerProfileRecord>;
  save(record: OwnerProfileRecord): Promise<OwnerProfileRecord>;
  recordEvent(
    ownerId: string,
    eventType: string,
    outcome: AccountEvent['outcome'],
    metadata?: Record<string, unknown>,
    requestId?: string | null,
  ): Promise<void>;
  listEvents(ownerId: string, limit?: number): Promise<AccountEvent[]>;
}

export interface OwnerRepositoryOptions {
  db?: DatabaseSync;
  now?: () => string;
  generateId?: () => string;
}

export function createOwnerRepository(options: OwnerRepositoryOptions = {}): OwnerRepository {
  const db = options.db ?? getDatabase();
  const now = options.now ?? (() => new Date().toISOString());
  const generateId = options.generateId ?? (() => crypto.randomUUID());

  function read(ownerId: string): OwnerProfileRecord | null {
    const row = db.prepare('SELECT * FROM owner_profiles WHERE owner_id = ?').get(ownerId) as
      OwnerRow | undefined;
    return row ? toRecord(row) : null;
  }

  return {
    async get(ownerId) {
      return read(ownerId);
    },

    async findByIdentifier(identifier) {
      const normalized = normalizeUsername(identifier);
      const row = db
        .prepare(
          `SELECT * FROM owner_profiles
           WHERE username_normalized = ? OR email_normalized = ? LIMIT 1`,
        )
        .get(normalized, normalizeEmail(identifier)) as OwnerRow | undefined;
      return row ? toRecord(row) : null;
    },

    async create(record) {
      db.prepare(
        `INSERT INTO owner_profiles (
           owner_id, username, username_normalized, email, email_normalized,
           display_name, preferred_name, avatar_data_url, time_zone, language,
           date_format, time_format, notification_preferences_json,
           security_preferences_json, password_hash, role, status,
           created_at, updated_at, last_login_at, password_changed_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        record.ownerId,
        record.username,
        record.usernameNormalized,
        record.email,
        record.emailNormalized,
        record.displayName,
        record.preferredName,
        record.avatarDataUrl,
        record.timeZone,
        record.language,
        record.dateFormat,
        record.timeFormat,
        JSON.stringify(record.notificationPreferences),
        JSON.stringify(record.securityPreferences),
        record.passwordHash,
        record.role,
        record.status,
        record.createdAt,
        record.updatedAt,
        record.lastLoginAt,
        record.passwordChangedAt,
      );
      const created = read(record.ownerId);
      if (!created) throw new Error('Owner profile could not be read back.');
      return created;
    },

    async save(record) {
      const result = db
        .prepare(
          `UPDATE owner_profiles SET
             username = ?, username_normalized = ?, email = ?, email_normalized = ?,
             display_name = ?, preferred_name = ?, avatar_data_url = ?, time_zone = ?,
             language = ?, date_format = ?, time_format = ?,
             notification_preferences_json = ?, security_preferences_json = ?,
             password_hash = ?, status = ?, updated_at = ?, last_login_at = ?,
             password_changed_at = ?
           WHERE owner_id = ?`,
        )
        .run(
          record.username,
          record.usernameNormalized,
          record.email,
          record.emailNormalized,
          record.displayName,
          record.preferredName,
          record.avatarDataUrl,
          record.timeZone,
          record.language,
          record.dateFormat,
          record.timeFormat,
          JSON.stringify(record.notificationPreferences),
          JSON.stringify(record.securityPreferences),
          record.passwordHash,
          record.status,
          now(),
          record.lastLoginAt,
          record.passwordChangedAt,
          record.ownerId,
        );
      if (Number(result.changes) === 0) throw new Error('Owner profile not found.');
      const saved = read(record.ownerId);
      if (!saved) throw new Error('Owner profile could not be read back.');
      return saved;
    },

    async recordEvent(ownerId, eventType, outcome, metadata = {}, requestId = null) {
      db.prepare(
        `INSERT INTO account_events
           (id, owner_id, event_type, outcome, request_id, metadata_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ).run(generateId(), ownerId, eventType, outcome, requestId, JSON.stringify(metadata), now());
    },

    async listEvents(ownerId, limit = 50) {
      const bounded = Math.min(100, Math.max(1, limit));
      const rows = db
        .prepare(
          `SELECT id, event_type, outcome, request_id, metadata_json, created_at
           FROM account_events WHERE owner_id = ? ORDER BY created_at DESC LIMIT ?`,
        )
        .all(ownerId, bounded) as unknown as EventRow[];
      return rows.map(toEvent);
    },
  };
}

let repository: OwnerRepository | null = null;

export function getOwnerRepository(): OwnerRepository {
  repository ??= createOwnerRepository();
  return repository;
}

export function resetOwnerRepositoryForTests(): void {
  repository = null;
}
