/* eslint-disable @typescript-eslint/require-await -- node:sqlite is synchronous; the repository contract stays Promise-based for future stores. */
import { createHash, randomBytes } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';

import { getDatabase } from '@/lib/db';

import type {
  GoogleConnectionRecord,
  GoogleOAuthConfigStatus,
  GoogleOAuthStateRecord,
  GoogleServiceConnectionRecord,
  GoogleServiceConnectionState,
} from './types';

interface ConfigRow {
  client_id: string;
  client_secret_ciphertext: string;
  redirect_uri: string;
  status: GoogleOAuthConfigStatus;
  last_verified_at: string | null;
  last_error_code: string | null;
  updated_at: string;
}

interface ConnectionRow {
  id: string;
  owner_id: string;
  account_subject: string;
  account_email: string | null;
  account_name: string | null;
  account_picture: string | null;
  scopes: string;
  token_ciphertext: string;
  token_expires_at: string | null;
  connected_at: string;
  last_verified_at: string | null;
  last_error_code: string | null;
  revoked_at: string | null;
}

interface ServiceRow {
  id: string;
  owner_id: string;
  connection_id: string;
  service_id: string;
  scopes: string;
  status: GoogleServiceConnectionState;
  connected_at: string;
  last_verified_at: string | null;
  last_error_code: string | null;
  metadata_json: string;
}

interface StateRow {
  owner_id: string;
  service_id: string;
  code_verifier: string;
  redirect_uri: string;
  scopes: string;
  expires_at: string;
}

function parseMetadata(value: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(value);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function connectionRecord(row: ConnectionRow): GoogleConnectionRecord {
  return {
    id: row.id,
    ownerId: row.owner_id,
    accountSubject: row.account_subject,
    accountEmail: row.account_email,
    accountName: row.account_name,
    accountPicture: row.account_picture,
    scopes: row.scopes,
    tokenCiphertext: row.token_ciphertext,
    tokenExpiresAt: row.token_expires_at,
    connectedAt: row.connected_at,
    lastVerifiedAt: row.last_verified_at,
    lastErrorCode: row.last_error_code,
    revokedAt: row.revoked_at,
  };
}

function serviceRecord(row: ServiceRow): GoogleServiceConnectionRecord {
  return {
    id: row.id,
    ownerId: row.owner_id,
    connectionId: row.connection_id,
    serviceId: row.service_id,
    scopes: row.scopes,
    status: row.status,
    connectedAt: row.connected_at,
    lastVerifiedAt: row.last_verified_at,
    lastErrorCode: row.last_error_code,
    metadata: parseMetadata(row.metadata_json),
  };
}

export interface GoogleOAuthConfigRecord {
  clientId: string;
  clientSecretCiphertext: string;
  redirectUri: string;
  status: GoogleOAuthConfigStatus;
  lastVerifiedAt: string | null;
  lastErrorCode: string | null;
  updatedAt: string;
}

export interface GoogleRepository {
  getConfig(): Promise<GoogleOAuthConfigRecord | null>;
  saveConfig(input: {
    clientId: string;
    clientSecretCiphertext: string;
    redirectUri: string;
    status: GoogleOAuthConfigStatus;
  }): Promise<GoogleOAuthConfigRecord>;
  updateConfigVerification(input: {
    status: GoogleOAuthConfigStatus;
    lastVerifiedAt: string | null;
    lastErrorCode: string | null;
  }): Promise<void>;
  deleteConfig(): Promise<void>;
  getConnection(ownerId: string): Promise<GoogleConnectionRecord | null>;
  saveConnection(input: {
    id: string;
    ownerId: string;
    accountSubject: string;
    accountEmail: string | null;
    accountName: string | null;
    accountPicture: string | null;
    scopes: string;
    tokenCiphertext: string;
    tokenExpiresAt: string | null;
  }): Promise<GoogleConnectionRecord>;
  updateConnectionTokens(
    ownerId: string,
    input: { tokenCiphertext: string; tokenExpiresAt: string | null; scopes: string },
  ): Promise<void>;
  markConnectionVerified(ownerId: string): Promise<void>;
  markConnectionError(ownerId: string, code: string): Promise<void>;
  markConnectionRevoked(ownerId: string): Promise<void>;
  getService(ownerId: string, serviceId: string): Promise<GoogleServiceConnectionRecord | null>;
  listServices(ownerId: string): Promise<GoogleServiceConnectionRecord[]>;
  saveService(input: {
    id: string;
    ownerId: string;
    connectionId: string;
    serviceId: string;
    scopes: string;
    status: GoogleServiceConnectionState;
    lastErrorCode: string | null;
    lastVerifiedAt?: string | null;
    metadata?: Record<string, unknown>;
  }): Promise<GoogleServiceConnectionRecord>;
  deleteService(ownerId: string, serviceId: string): Promise<void>;
  deleteAllServices(ownerId: string): Promise<void>;
  createState(input: GoogleOAuthStateRecord): Promise<string>;
  consumeState(
    ownerId: string,
    serviceId: string,
    state: string,
  ): Promise<GoogleOAuthStateRecord | null>;
  recordEvent(
    ownerId: string,
    eventType: string,
    outcome: 'success' | 'failure' | 'denied' | 'info',
    metadata?: Record<string, unknown>,
  ): Promise<void>;
}

export interface GoogleRepositoryOptions {
  db?: DatabaseSync;
  now?: () => string;
  generateId?: () => string;
}

function stateHash(state: string): string {
  return createHash('sha256').update(state).digest('hex');
}

export function createGoogleRepository(options: GoogleRepositoryOptions = {}): GoogleRepository {
  const db = options.db ?? getDatabase();
  const now = options.now ?? (() => new Date().toISOString());
  const generateId = options.generateId ?? (() => crypto.randomUUID());

  function readConfig(): GoogleOAuthConfigRecord | null {
    const row = db.prepare('SELECT * FROM google_oauth_config WHERE id = ?').get('default') as
      ConfigRow | undefined;
    if (!row) return null;
    return {
      clientId: row.client_id,
      clientSecretCiphertext: row.client_secret_ciphertext,
      redirectUri: row.redirect_uri,
      status: row.status,
      lastVerifiedAt: row.last_verified_at,
      lastErrorCode: row.last_error_code,
      updatedAt: row.updated_at,
    };
  }

  return {
    async getConfig() {
      return readConfig();
    },

    async saveConfig(input) {
      db.prepare(
        `INSERT INTO google_oauth_config
           (id, client_id, client_secret_ciphertext, redirect_uri, status, last_verified_at, last_error_code, updated_at)
         VALUES ('default', ?, ?, ?, ?, NULL, NULL, ?)
         ON CONFLICT(id) DO UPDATE SET
           client_id = excluded.client_id,
           client_secret_ciphertext = excluded.client_secret_ciphertext,
           redirect_uri = excluded.redirect_uri,
           status = excluded.status,
           last_verified_at = NULL,
           last_error_code = NULL,
           updated_at = excluded.updated_at`,
      ).run(input.clientId, input.clientSecretCiphertext, input.redirectUri, input.status, now());
      const saved = readConfig();
      if (!saved) throw new Error('Google OAuth configuration could not be read back.');
      return saved;
    },

    async updateConfigVerification(input) {
      db.prepare(
        `UPDATE google_oauth_config SET status = ?, last_verified_at = ?,
           last_error_code = ?, updated_at = ? WHERE id = 'default'`,
      ).run(input.status, input.lastVerifiedAt, input.lastErrorCode, now());
    },

    async deleteConfig() {
      db.prepare("DELETE FROM google_oauth_config WHERE id = 'default'").run();
    },

    async getConnection(ownerId) {
      const row = db.prepare('SELECT * FROM google_connections WHERE owner_id = ?').get(ownerId) as
        ConnectionRow | undefined;
      return row ? connectionRecord(row) : null;
    },

    async saveConnection(input) {
      db.prepare(
        `INSERT INTO google_connections
           (id, owner_id, account_subject, account_email, account_name, account_picture,
            scopes, token_ciphertext, token_expires_at, connected_at, last_verified_at,
            last_error_code, revoked_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, NULL)
         ON CONFLICT(owner_id) DO UPDATE SET
           account_subject = excluded.account_subject,
           account_email = excluded.account_email,
           account_name = excluded.account_name,
           account_picture = excluded.account_picture,
           scopes = excluded.scopes,
           token_ciphertext = excluded.token_ciphertext,
           token_expires_at = excluded.token_expires_at,
           connected_at = excluded.connected_at,
           last_verified_at = NULL,
           last_error_code = NULL,
           revoked_at = NULL`,
      ).run(
        input.id,
        input.ownerId,
        input.accountSubject,
        input.accountEmail,
        input.accountName,
        input.accountPicture,
        input.scopes,
        input.tokenCiphertext,
        input.tokenExpiresAt,
        now(),
      );
      const row = db
        .prepare('SELECT * FROM google_connections WHERE owner_id = ?')
        .get(input.ownerId) as ConnectionRow | undefined;
      if (!row) throw new Error('Google connection could not be read back.');
      return connectionRecord(row);
    },

    async updateConnectionTokens(ownerId, input) {
      db.prepare(
        `UPDATE google_connections SET token_ciphertext = ?, token_expires_at = ?,
           scopes = ?, last_error_code = NULL WHERE owner_id = ? AND revoked_at IS NULL`,
      ).run(input.tokenCiphertext, input.tokenExpiresAt, input.scopes, ownerId);
    },

    async markConnectionVerified(ownerId) {
      db.prepare(
        `UPDATE google_connections SET last_verified_at = ?, last_error_code = NULL
         WHERE owner_id = ? AND revoked_at IS NULL`,
      ).run(now(), ownerId);
    },

    async markConnectionError(ownerId, code) {
      db.prepare('UPDATE google_connections SET last_error_code = ? WHERE owner_id = ?').run(
        code,
        ownerId,
      );
    },

    async markConnectionRevoked(ownerId) {
      db.prepare(
        `UPDATE google_connections SET token_ciphertext = '', token_expires_at = NULL,
           last_verified_at = NULL, revoked_at = ?, last_error_code = NULL
         WHERE owner_id = ?`,
      ).run(now(), ownerId);
    },

    async getService(ownerId, serviceId) {
      const row = db
        .prepare('SELECT * FROM google_service_connections WHERE owner_id = ? AND service_id = ?')
        .get(ownerId, serviceId) as ServiceRow | undefined;
      return row ? serviceRecord(row) : null;
    },

    async listServices(ownerId) {
      const rows = db
        .prepare(
          'SELECT * FROM google_service_connections WHERE owner_id = ? ORDER BY connected_at DESC',
        )
        .all(ownerId) as unknown as ServiceRow[];
      return rows.map(serviceRecord);
    },

    async saveService(input) {
      db.prepare(
        `INSERT INTO google_service_connections
           (id, owner_id, connection_id, service_id, scopes, status, connected_at,
            last_verified_at, last_error_code, metadata_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(owner_id, service_id) DO UPDATE SET
           connection_id = excluded.connection_id,
           scopes = excluded.scopes,
           status = excluded.status,
           connected_at = excluded.connected_at,
           last_verified_at = excluded.last_verified_at,
           last_error_code = excluded.last_error_code,
           metadata_json = excluded.metadata_json`,
      ).run(
        input.id,
        input.ownerId,
        input.connectionId,
        input.serviceId,
        input.scopes,
        input.status,
        now(),
        input.lastVerifiedAt ?? null,
        input.lastErrorCode,
        JSON.stringify(input.metadata ?? {}),
      );
      const row = db
        .prepare('SELECT * FROM google_service_connections WHERE owner_id = ? AND service_id = ?')
        .get(input.ownerId, input.serviceId) as ServiceRow | undefined;
      if (!row) throw new Error('Google service connection could not be read back.');
      return serviceRecord(row);
    },

    async deleteService(ownerId, serviceId) {
      db.prepare(
        'DELETE FROM google_service_connections WHERE owner_id = ? AND service_id = ?',
      ).run(ownerId, serviceId);
    },

    async deleteAllServices(ownerId) {
      db.prepare('DELETE FROM google_service_connections WHERE owner_id = ?').run(ownerId);
    },

    async createState(input) {
      const state = `${input.serviceId}.${randomBytes(32).toString('base64url')}`;
      db.prepare(
        `INSERT INTO google_oauth_states
           (state_hash, owner_id, service_id, code_verifier, redirect_uri, scopes, created_at, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        stateHash(state),
        input.ownerId,
        input.serviceId,
        input.codeVerifier,
        input.redirectUri,
        input.scopes,
        now(),
        input.expiresAt,
      );
      return state;
    },

    async consumeState(ownerId, serviceId, state) {
      if (!state || state.length > 200) return null;
      const hash = stateHash(state);
      const timestamp = now();
      const row = db
        .prepare(
          `SELECT owner_id, service_id, code_verifier, redirect_uri, scopes, expires_at
           FROM google_oauth_states
           WHERE state_hash = ? AND owner_id = ? AND service_id = ? AND consumed_at IS NULL`,
        )
        .get(hash, ownerId, serviceId) as StateRow | undefined;
      if (!row || row.expires_at <= timestamp) return null;
      const result = db
        .prepare(
          'UPDATE google_oauth_states SET consumed_at = ? WHERE state_hash = ? AND consumed_at IS NULL',
        )
        .run(timestamp, hash);
      if (Number(result.changes) === 0) return null;
      return {
        ownerId: row.owner_id,
        serviceId: row.service_id,
        codeVerifier: row.code_verifier,
        redirectUri: row.redirect_uri,
        scopes: row.scopes,
        expiresAt: row.expires_at,
      };
    },

    async recordEvent(ownerId, eventType, outcome, metadata = {}) {
      db.prepare(
        `INSERT INTO account_events
           (id, owner_id, event_type, outcome, request_id, metadata_json, created_at)
         VALUES (?, ?, ?, ?, NULL, ?, ?)`,
      ).run(generateId(), ownerId, eventType, outcome, JSON.stringify(metadata), now());
    },
  };
}

let repository: GoogleRepository | null = null;

export function getGoogleRepository(): GoogleRepository {
  repository ??= createGoogleRepository();
  return repository;
}

export function resetGoogleRepositoryForTests(): void {
  repository = null;
}
