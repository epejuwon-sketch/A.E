/* eslint-disable @typescript-eslint/require-await -- node:sqlite is synchronous; the repository contract stays Promise-based for future stores. */
import { createHash, randomBytes } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';

import { getDatabase } from '@/lib/db';

import type { DriveConnectionRecord } from './types';

interface ConnectionRow {
  owner_id: string;
  account_label: string | null;
  scopes: string;
  token_ciphertext: string;
  token_expires_at: string | null;
  connected_at: string;
  last_verified_at: string | null;
  revoked_at: string | null;
}

function toRecord(row: ConnectionRow): DriveConnectionRecord {
  return {
    ownerId: row.owner_id,
    accountLabel: row.account_label,
    scopes: row.scopes,
    tokenCiphertext: row.token_ciphertext,
    tokenExpiresAt: row.token_expires_at,
    connectedAt: row.connected_at,
    lastVerifiedAt: row.last_verified_at,
    revokedAt: row.revoked_at,
  };
}

export interface DriveConnectionRepository {
  getConnection(ownerId: string): Promise<DriveConnectionRecord | null>;
  saveConnection(
    ownerId: string,
    input: {
      accountLabel: string | null;
      scopes: string;
      tokenCiphertext: string;
      tokenExpiresAt: string | null;
    },
  ): Promise<DriveConnectionRecord>;
  markVerified(ownerId: string): Promise<void>;
  markRevoked(ownerId: string): Promise<void>;
  createState(ownerId: string, provider: string, ttlMs?: number): Promise<string>;
  consumeState(ownerId: string, provider: string, state: string): Promise<boolean>;
  recordEvent(ownerId: string, action: string, metadata: Record<string, unknown>): Promise<void>;
}

export interface DriveRepositoryOptions {
  db?: DatabaseSync;
  now?: () => string;
  generateId?: () => string;
}

function stateHash(state: string): string {
  return createHash('sha256').update(state).digest('hex');
}

export function createDriveConnectionRepository(
  options: DriveRepositoryOptions = {},
): DriveConnectionRepository {
  const db = options.db ?? getDatabase();
  const now = options.now ?? (() => new Date().toISOString());
  const generateId = options.generateId ?? (() => crypto.randomUUID());

  return {
    async getConnection(ownerId) {
      const row = db.prepare('SELECT * FROM drive_connections WHERE owner_id = ?').get(ownerId) as
        ConnectionRow | undefined;
      return row ? toRecord(row) : null;
    },

    async saveConnection(ownerId, input) {
      const timestamp = now();
      db.prepare(
        `INSERT INTO drive_connections
           (owner_id, account_label, scopes, token_ciphertext, token_expires_at, connected_at, last_verified_at, revoked_at)
         VALUES (?, ?, ?, ?, ?, ?, NULL, NULL)
         ON CONFLICT(owner_id) DO UPDATE SET
           account_label = excluded.account_label,
           scopes = excluded.scopes,
           token_ciphertext = excluded.token_ciphertext,
           token_expires_at = excluded.token_expires_at,
           connected_at = excluded.connected_at,
           last_verified_at = NULL,
           revoked_at = NULL`,
      ).run(
        ownerId,
        input.accountLabel,
        input.scopes,
        input.tokenCiphertext,
        input.tokenExpiresAt,
        timestamp,
      );
      const row = db.prepare('SELECT * FROM drive_connections WHERE owner_id = ?').get(ownerId) as
        ConnectionRow | undefined;
      if (!row) throw new Error('Drive connection could not be read back.');
      return toRecord(row);
    },

    async markVerified(ownerId) {
      db.prepare(
        'UPDATE drive_connections SET last_verified_at = ? WHERE owner_id = ? AND revoked_at IS NULL',
      ).run(now(), ownerId);
    },

    async markRevoked(ownerId) {
      const timestamp = now();
      db.prepare(
        `UPDATE drive_connections SET token_ciphertext = '', token_expires_at = NULL,
           last_verified_at = NULL, revoked_at = ? WHERE owner_id = ?`,
      ).run(timestamp, ownerId);
    },

    async createState(ownerId, provider, ttlMs = 10 * 60 * 1000) {
      const state = randomBytes(32).toString('base64url');
      const timestamp = now();
      db.prepare(
        `INSERT INTO oauth_states (state_hash, owner_id, provider, created_at, expires_at)
         VALUES (?, ?, ?, ?, ?)`,
      ).run(
        stateHash(state),
        ownerId,
        provider,
        timestamp,
        new Date(Date.parse(timestamp) + ttlMs).toISOString(),
      );
      return state;
    },

    async consumeState(ownerId, provider, state) {
      if (!state || state.length > 200) return false;
      const hash = stateHash(state);
      const timestamp = now();
      const row = db
        .prepare(
          `SELECT * FROM oauth_states
           WHERE state_hash = ? AND owner_id = ? AND provider = ? AND consumed_at IS NULL`,
        )
        .get(hash, ownerId, provider) as { expires_at: string } | undefined;
      if (!row || row.expires_at <= timestamp) return false;
      const result = db
        .prepare(
          'UPDATE oauth_states SET consumed_at = ? WHERE state_hash = ? AND consumed_at IS NULL',
        )
        .run(timestamp, hash);
      return Number(result.changes) > 0;
    },

    async recordEvent(ownerId, action, metadata) {
      db.prepare(
        `INSERT INTO memory_audit (id, owner_id, action, memory_id, metadata_json, created_at)
         VALUES (?, ?, ?, NULL, ?, ?)`,
      ).run(generateId(), ownerId, action, JSON.stringify(metadata), now());
    },
  };
}

let repository: DriveConnectionRepository | null = null;

export function getDriveConnectionRepository(): DriveConnectionRepository {
  repository ??= createDriveConnectionRepository();
  return repository;
}

export function resetDriveConnectionRepositoryForTests(): void {
  repository = null;
}
