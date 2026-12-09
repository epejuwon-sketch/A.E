import type { DatabaseSync } from 'node:sqlite';

import { getDatabase } from '@/lib/db';

import type { DigitalProviderId } from './types';

export interface DigitalVerificationRecord {
  ownerId: string;
  providerId: DigitalProviderId;
  status: 'connected' | 'error';
  detail: string;
  verifiedAt: string | null;
  lastErrorCode: string | null;
  metadata: Record<string, unknown>;
  updatedAt: string;
}

export interface DigitalVerificationRepository {
  get(ownerId: string, providerId: DigitalProviderId): Promise<DigitalVerificationRecord | null>;
  list(ownerId: string): Promise<DigitalVerificationRecord[]>;
  save(record: DigitalVerificationRecord): Promise<void>;
}

interface Row {
  owner_id: string;
  provider_id: string;
  status: string;
  detail: string;
  verified_at: string | null;
  last_error_code: string | null;
  metadata_json: string;
  updated_at: string;
}

function toRecord(row: Row): DigitalVerificationRecord {
  return {
    ownerId: row.owner_id,
    providerId: row.provider_id as DigitalProviderId,
    status: row.status === 'error' ? 'error' : 'connected',
    detail: row.detail,
    verifiedAt: row.verified_at,
    lastErrorCode: row.last_error_code,
    metadata: JSON.parse(row.metadata_json || '{}') as Record<string, unknown>,
    updatedAt: row.updated_at,
  };
}

export function createSqliteDigitalVerificationRepository(
  options: { db?: DatabaseSync } = {},
): DigitalVerificationRepository {
  const db = options.db ?? getDatabase();
  return {
    get(ownerId, providerId) {
      const row = db
        .prepare(
          'SELECT * FROM google_digital_verifications WHERE owner_id = ? AND provider_id = ?',
        )
        .get(ownerId, providerId) as Row | undefined;
      return Promise.resolve(row ? toRecord(row) : null);
    },
    list(ownerId) {
      const rows = db
        .prepare(
          'SELECT * FROM google_digital_verifications WHERE owner_id = ? ORDER BY provider_id',
        )
        .all(ownerId) as unknown as Row[];
      return Promise.resolve(rows.map(toRecord));
    },
    save(record) {
      db.prepare(
        `INSERT INTO google_digital_verifications
           (owner_id, provider_id, status, detail, verified_at, last_error_code, metadata_json, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(owner_id, provider_id) DO UPDATE SET
           status = excluded.status,
           detail = excluded.detail,
           verified_at = excluded.verified_at,
           last_error_code = excluded.last_error_code,
           metadata_json = excluded.metadata_json,
           updated_at = excluded.updated_at`,
      ).run(
        record.ownerId,
        record.providerId,
        record.status,
        record.detail,
        record.verifiedAt,
        record.lastErrorCode,
        JSON.stringify(record.metadata),
        record.updatedAt,
      );
      return Promise.resolve();
    },
  };
}

let defaultRepository: DigitalVerificationRepository | null = null;

export function getDigitalVerificationRepository(): DigitalVerificationRepository {
  defaultRepository ??= createSqliteDigitalVerificationRepository();
  return defaultRepository;
}

export function resetDigitalVerificationRepositoryForTests(): void {
  defaultRepository = null;
}
