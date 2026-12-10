import type { DatabaseSync } from 'node:sqlite';

import type { Role } from './roles';

export const AUTH_METHODS = [
  'development',
  'owner_passphrase',
  'admin_passphrase',
  'owner_account',
] as const;

export type AuthMethod = (typeof AUTH_METHODS)[number];

export interface SessionRecord {
  id: string;
  subject: string;
  role: Role;
  authMethod: AuthMethod;
  createdAt: string;
  expiresAt: string;
  lastSeenAt: string;
  revokedAt: string | null;
  userAgent: string | null;
}

export interface RegisterSessionInput {
  id: string;
  subject: string;
  role: Role;
  authMethod: AuthMethod;
  createdAt: string;
  expiresAt: string;
  userAgent?: string | null;
}

export interface SessionRegistry {
  register(input: RegisterSessionInput): void;
  findActive(id: string, now?: Date): SessionRecord | null;
  touch(id: string, now?: Date): void;
  revoke(id: string, now?: Date): boolean;
  revokeAllForSubject(subject: string, now?: Date): number;
  revokeAllForSubjectExcept(subject: string, keepSessionId: string, now?: Date): number;
  revokeForSubject(id: string, subject: string, now?: Date): boolean;
  listActiveForSubject(subject: string, now?: Date): SessionRecord[];
  countActiveForSubject(subject: string, now?: Date): number;
  purgeExpired(now?: Date): number;
}

interface SessionRow {
  id: string;
  subject: string;
  role: Role;
  auth_method: AuthMethod;
  created_at: string;
  expires_at: string;
  last_seen_at: string;
  revoked_at: string | null;
  user_agent: string | null;
}

const TOUCH_INTERVAL_MS = 60_000;

function toRecord(row: SessionRow): SessionRecord {
  return {
    id: row.id,
    subject: row.subject,
    role: row.role,
    authMethod: row.auth_method,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    lastSeenAt: row.last_seen_at,
    revokedAt: row.revoked_at,
    userAgent: row.user_agent,
  };
}

/**
 * Server-side session registry. The signed cookie proves possession; this table
 * proves the session is still allowed, which makes logout and revocation real.
 */
export function createSessionRegistry(db: DatabaseSync): SessionRegistry {
  return {
    register(input: RegisterSessionInput): void {
      db.prepare(
        `INSERT INTO sessions
           (id, subject, role, auth_method, created_at, expires_at, last_seen_at, user_agent)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        input.id,
        input.subject,
        input.role,
        input.authMethod,
        input.createdAt,
        input.expiresAt,
        input.createdAt,
        input.userAgent ?? null,
      );
    },

    findActive(id: string, now: Date = new Date()): SessionRecord | null {
      const row = db.prepare('SELECT * FROM sessions WHERE id = ?').get(id) as
        SessionRow | undefined;
      if (!row) return null;
      if (row.revoked_at !== null) return null;
      if (Date.parse(row.expires_at) <= now.getTime()) return null;
      return toRecord(row);
    },

    touch(id: string, now: Date = new Date()): void {
      const row = db.prepare('SELECT last_seen_at FROM sessions WHERE id = ?').get(id) as
        { last_seen_at: string } | undefined;
      if (!row) return;
      if (now.getTime() - Date.parse(row.last_seen_at) < TOUCH_INTERVAL_MS) return;
      db.prepare('UPDATE sessions SET last_seen_at = ? WHERE id = ?').run(now.toISOString(), id);
    },

    revoke(id: string, now: Date = new Date()): boolean {
      const result = db
        .prepare('UPDATE sessions SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL')
        .run(now.toISOString(), id);
      return Number(result.changes) > 0;
    },

    revokeAllForSubject(subject: string, now: Date = new Date()): number {
      const result = db
        .prepare('UPDATE sessions SET revoked_at = ? WHERE subject = ? AND revoked_at IS NULL')
        .run(now.toISOString(), subject);
      return Number(result.changes);
    },

    revokeAllForSubjectExcept(subject, keepSessionId, now = new Date()) {
      const result = db
        .prepare(
          `UPDATE sessions SET revoked_at = ?
           WHERE subject = ? AND id <> ? AND revoked_at IS NULL`,
        )
        .run(now.toISOString(), subject, keepSessionId);
      return Number(result.changes);
    },

    revokeForSubject(id, subject, now = new Date()) {
      const result = db
        .prepare(
          `UPDATE sessions SET revoked_at = ?
           WHERE id = ? AND subject = ? AND revoked_at IS NULL`,
        )
        .run(now.toISOString(), id, subject);
      return Number(result.changes) > 0;
    },

    listActiveForSubject(subject, now = new Date()) {
      const rows = db
        .prepare(
          `SELECT * FROM sessions
           WHERE subject = ? AND revoked_at IS NULL AND expires_at > ?
           ORDER BY last_seen_at DESC`,
        )
        .all(subject, now.toISOString()) as unknown as SessionRow[];
      return rows.map(toRecord);
    },

    countActiveForSubject(subject: string, now: Date = new Date()): number {
      const row = db
        .prepare(
          `SELECT COUNT(*) AS count FROM sessions
           WHERE subject = ? AND revoked_at IS NULL AND expires_at > ?`,
        )
        .get(subject, now.toISOString()) as { count: number };
      return Number(row.count);
    },

    purgeExpired(now: Date = new Date()): number {
      const result = db
        .prepare('DELETE FROM sessions WHERE expires_at <= ? OR revoked_at IS NOT NULL')
        .run(now.toISOString());
      return Number(result.changes);
    },
  };
}
