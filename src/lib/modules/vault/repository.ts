import type { DatabaseSync } from 'node:sqlite';

import { getDatabase } from '@/lib/db';

import type {
  ProviderHealthState,
  VaultCredentialSource,
  VaultCredentialStatus,
  VaultScope,
} from './types';

export interface VaultCredentialRow {
  id: string;
  owner_id: string;
  provider_id: string;
  variable_name: string;
  scope: VaultScope;
  ciphertext: string;
  key_fingerprint: string;
  value_fingerprint: string;
  masked_hint: string;
  source: VaultCredentialSource;
  batch_id: string | null;
  status: VaultCredentialStatus;
  revision: number;
  created_at: string;
  updated_at: string;
  last_rotated_at: string | null;
  revoked_at: string | null;
}

export interface VaultValidationRow {
  id: string;
  owner_id: string;
  provider_id: string;
  state: ProviderHealthState;
  verified: number;
  detail: string;
  error_code: string | null;
  latency_ms: number | null;
  credential_fingerprint: string;
  checked_at: string;
  last_success_at: string | null;
  metadata_json: string;
}

export interface VaultEventRow {
  id: string;
  owner_id: string;
  credential_id: string | null;
  batch_id: string | null;
  provider_id: string | null;
  variable_name: string;
  operation: 'preview' | 'import' | 'replace' | 'revoke' | 'validate' | 'reject';
  outcome: 'success' | 'failure' | 'denied' | 'info';
  actor: string;
  request_id: string | null;
  detail_json: string;
  created_at: string;
}

export interface VaultRepository {
  transaction<T>(operation: () => T): T;
  createBatch(input: {
    id: string;
    ownerId: string;
    source: VaultCredentialSource;
    fileName: string | null;
    scope: VaultScope;
    importedCount: number;
    replacedCount: number;
    skippedCount: number;
    rejectedCount: number;
    createdAt: string;
  }): void;
  createCredential(input: {
    id: string;
    ownerId: string;
    providerId: string;
    variableName: string;
    scope: VaultScope;
    ciphertext: string;
    keyFingerprint: string;
    valueFingerprint: string;
    maskedHint: string;
    source: VaultCredentialSource;
    batchId: string | null;
    revision: number;
    createdAt: string;
  }): VaultCredentialRow;
  markReplaced(ownerId: string, credentialId: string, updatedAt: string): void;
  revoke(ownerId: string, credentialId: string, revokedAt: string): void;
  findActive(ownerId: string, variableName: string, scope: VaultScope): VaultCredentialRow | null;
  listActiveForProvider(
    ownerId: string,
    providerId: string,
    scope: VaultScope,
  ): VaultCredentialRow[];
  list(ownerId: string, includeRevoked: boolean): VaultCredentialRow[];
  counts(ownerId: string): { active: number; revoked: number };
  recordEvent(input: {
    id: string;
    ownerId: string;
    credentialId: string | null;
    batchId: string | null;
    providerId: string | null;
    variableName: string;
    operation: VaultEventRow['operation'];
    outcome: VaultEventRow['outcome'];
    actor: string;
    requestId: string | null;
    detail: Record<string, unknown>;
    createdAt: string;
  }): void;
  getValidation(ownerId: string, providerId: string): VaultValidationRow | null;
  saveValidation(input: {
    id: string;
    ownerId: string;
    providerId: string;
    state: ProviderHealthState;
    verified: boolean;
    detail: string;
    errorCode: string | null;
    latencyMs: number | null;
    credentialFingerprint: string;
    checkedAt: string;
    lastSuccessAt: string | null;
    metadata: Record<string, unknown>;
  }): VaultValidationRow;
}

export interface VaultRepositoryOptions {
  db?: DatabaseSync;
}

export function createVaultRepository(options: VaultRepositoryOptions = {}): VaultRepository {
  const db = options.db ?? getDatabase();

  function rowFor(
    ownerId: string,
    variableName: string,
    scope: VaultScope,
  ): VaultCredentialRow | null {
    const row = db
      .prepare(
        `SELECT * FROM vault_credentials
         WHERE owner_id = ? AND variable_name = ? AND scope = ? AND status = 'active'
         LIMIT 1`,
      )
      .get(ownerId, variableName, scope) as VaultCredentialRow | undefined;
    return row ?? null;
  }

  function validationFor(ownerId: string, providerId: string): VaultValidationRow | null {
    const row = db
      .prepare(
        `SELECT * FROM vault_provider_validations WHERE owner_id = ? AND provider_id = ? LIMIT 1`,
      )
      .get(ownerId, providerId) as VaultValidationRow | undefined;
    return row ?? null;
  }

  return {
    transaction<T>(operation: () => T): T {
      db.exec('BEGIN IMMEDIATE');
      let open = true;
      try {
        const result = operation();
        db.exec('COMMIT');
        open = false;
        return result;
      } finally {
        if (open) db.exec('ROLLBACK');
      }
    },

    createBatch(input) {
      db.prepare(
        `INSERT INTO vault_import_batches (
           id, owner_id, source, file_name, scope, imported_count, replaced_count,
           skipped_count, rejected_count, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        input.id,
        input.ownerId,
        input.source,
        input.fileName,
        input.scope,
        input.importedCount,
        input.replacedCount,
        input.skippedCount,
        input.rejectedCount,
        input.createdAt,
      );
    },

    createCredential(input) {
      db.prepare(
        `INSERT INTO vault_credentials (
           id, owner_id, provider_id, variable_name, scope, ciphertext, key_fingerprint,
           value_fingerprint, masked_hint, source, batch_id, status, revision,
           created_at, updated_at, last_rotated_at, revoked_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, NULL)`,
      ).run(
        input.id,
        input.ownerId,
        input.providerId,
        input.variableName,
        input.scope,
        input.ciphertext,
        input.keyFingerprint,
        input.valueFingerprint,
        input.maskedHint,
        input.source,
        input.batchId,
        input.revision,
        input.createdAt,
        input.createdAt,
        input.revision > 1 ? input.createdAt : null,
      );
      const created = rowFor(input.ownerId, input.variableName, input.scope);
      if (!created) throw new Error('The encrypted credential could not be read back.');
      return created;
    },

    markReplaced(ownerId, credentialId, updatedAt) {
      db.prepare(
        `UPDATE vault_credentials
         SET status = 'replaced', updated_at = ?
         WHERE owner_id = ? AND id = ? AND status = 'active'`,
      ).run(updatedAt, ownerId, credentialId);
    },

    revoke(ownerId, credentialId, revokedAt) {
      db.prepare(
        `UPDATE vault_credentials
         SET status = 'revoked', revoked_at = ?, updated_at = ?
         WHERE owner_id = ? AND id = ? AND status = 'active'`,
      ).run(revokedAt, revokedAt, ownerId, credentialId);
    },

    findActive: rowFor,

    listActiveForProvider(ownerId, providerId, scope) {
      return db
        .prepare(
          `SELECT * FROM vault_credentials
           WHERE owner_id = ? AND provider_id = ? AND scope = ? AND status = 'active'
           ORDER BY variable_name ASC`,
        )
        .all(ownerId, providerId, scope) as unknown as VaultCredentialRow[];
    },

    list(ownerId, includeRevoked) {
      const sql = includeRevoked
        ? `SELECT * FROM vault_credentials WHERE owner_id = ? ORDER BY updated_at DESC`
        : `SELECT * FROM vault_credentials WHERE owner_id = ? AND status = 'active' ORDER BY updated_at DESC`;
      return db.prepare(sql).all(ownerId) as unknown as VaultCredentialRow[];
    },

    counts(ownerId) {
      const row = db
        .prepare(
          `SELECT
             SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) AS active,
             SUM(CASE WHEN status = 'revoked' THEN 1 ELSE 0 END) AS revoked
           FROM vault_credentials WHERE owner_id = ?`,
        )
        .get(ownerId) as { active: number | null; revoked: number | null };
      return { active: row.active ?? 0, revoked: row.revoked ?? 0 };
    },

    recordEvent(input) {
      db.prepare(
        `INSERT INTO vault_credential_events (
           id, owner_id, credential_id, batch_id, provider_id, variable_name,
           operation, outcome, actor, request_id, detail_json, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        input.id,
        input.ownerId,
        input.credentialId,
        input.batchId,
        input.providerId,
        input.variableName,
        input.operation,
        input.outcome,
        input.actor,
        input.requestId,
        JSON.stringify(input.detail),
        input.createdAt,
      );
    },

    getValidation: validationFor,

    saveValidation(input) {
      db.prepare(
        `INSERT INTO vault_provider_validations (
           id, owner_id, provider_id, state, verified, detail, error_code, latency_ms,
           credential_fingerprint, checked_at, last_success_at, metadata_json
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(owner_id, provider_id) DO UPDATE SET
           state = excluded.state,
           verified = excluded.verified,
           detail = excluded.detail,
           error_code = excluded.error_code,
           latency_ms = excluded.latency_ms,
           credential_fingerprint = excluded.credential_fingerprint,
           checked_at = excluded.checked_at,
           last_success_at = excluded.last_success_at,
           metadata_json = excluded.metadata_json`,
      ).run(
        input.id,
        input.ownerId,
        input.providerId,
        input.state,
        input.verified ? 1 : 0,
        input.detail,
        input.errorCode,
        input.latencyMs,
        input.credentialFingerprint,
        input.checkedAt,
        input.lastSuccessAt,
        JSON.stringify(input.metadata),
      );
      const saved = validationFor(input.ownerId, input.providerId);
      if (!saved) throw new Error('The provider validation result could not be read back.');
      return saved;
    },
  };
}

let repository: VaultRepository | null = null;

export function getVaultRepository(): VaultRepository {
  repository ??= createVaultRepository();
  return repository;
}

export function resetVaultRepositoryForTests(): void {
  repository = null;
}
