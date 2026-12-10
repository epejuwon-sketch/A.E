/* eslint-disable @typescript-eslint/require-await -- node:sqlite is synchronous; the repository contract stays Promise-based. */
import type { DatabaseSync } from 'node:sqlite';

import { getDatabase } from '@/lib/db';

import type {
  EmailAccountRecord,
  EmailAccountStatus,
  EmailDiscoveryConfidence,
  EmailDiscoveryRecord,
  EmailDiscoveryStatus,
  EmailEvidenceCategory,
  EmailEvidenceRecord,
  EmailProviderId,
  EmailRepository,
  EmailScanMode,
  EmailScanRecord,
  EmailScanStatus,
  EmailScanTrigger,
  EmailScanFrequency,
  EmailServiceCategory,
} from './types';

interface AccountRow {
  id: string;
  owner_id: string;
  provider: EmailProviderId;
  account_subject: string;
  email_address: string;
  display_name: string | null;
  scopes: string;
  token_ciphertext: string | null;
  token_expires_at: string | null;
  status: EmailAccountStatus;
  history_id: string | null;
  last_scan_at: string | null;
  last_verified_at: string | null;
  last_error_code: string | null;
  scan_frequency: EmailScanFrequency;
  lookback_days: number;
  retention_days: number;
  schedule_id: string | null;
  connected_at: string;
  updated_at: string;
  revoked_at: string | null;
}

interface ScanRow {
  id: string;
  owner_id: string;
  account_id: string;
  status: EmailScanStatus;
  trigger: EmailScanTrigger;
  mode: EmailScanMode;
  job_id: string | null;
  history_id_before: string | null;
  history_id_after: string | null;
  fallback_used: number;
  messages_scanned: number;
  messages_matched: number;
  services_found: number;
  new_services: number;
  changed_services: number;
  error_code: string | null;
  error_detail: string | null;
  started_at: string | null;
  completed_at: string | null;
  created_at: string;
}

interface DiscoveryRow {
  id: string;
  owner_id: string;
  account_id: string;
  service_key: string;
  service_name: string;
  category: EmailServiceCategory;
  website_url: string | null;
  integration_id: string | null;
  discovery_status: EmailDiscoveryStatus;
  confidence: EmailDiscoveryConfidence;
  evidence_categories_json: string;
  first_discovered_at: string;
  last_evidence_at: string;
  last_email_at: string | null;
  email_count: number;
  evidence_summary: string;
  confirmed_at: string | null;
  dismissed_at: string | null;
  created_at: string;
  updated_at: string;
}

interface EvidenceRow {
  id: string;
  owner_id: string;
  account_id: string;
  discovery_id: string;
  scan_id: string;
  message_id: string;
  thread_id: string | null;
  sender_domain: string;
  received_at: string | null;
  evidence_category: EmailEvidenceCategory;
  confidence: EmailDiscoveryConfidence;
  reason_code: string;
  subject_hash: string;
  created_at: string;
}

function parseJsonArray<T extends string>(value: string): T[] {
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed)
      ? (parsed.filter((entry) => typeof entry === 'string') as T[])
      : [];
  } catch {
    return [];
  }
}

function accountRecord(row: AccountRow): EmailAccountRecord {
  return {
    id: row.id,
    ownerId: row.owner_id,
    provider: row.provider,
    accountSubject: row.account_subject,
    emailAddress: row.email_address,
    displayName: row.display_name,
    scopes: row.scopes,
    tokenCiphertext: row.token_ciphertext,
    tokenExpiresAt: row.token_expires_at,
    status: row.status,
    historyId: row.history_id,
    lastScanAt: row.last_scan_at,
    lastVerifiedAt: row.last_verified_at,
    lastErrorCode: row.last_error_code,
    scanFrequency: row.scan_frequency,
    lookbackDays: row.lookback_days,
    retentionDays: row.retention_days,
    scheduleId: row.schedule_id,
    connectedAt: row.connected_at,
    updatedAt: row.updated_at,
    revokedAt: row.revoked_at,
  };
}

function scanRecord(row: ScanRow): EmailScanRecord {
  return {
    id: row.id,
    ownerId: row.owner_id,
    accountId: row.account_id,
    status: row.status,
    trigger: row.trigger,
    mode: row.mode,
    jobId: row.job_id,
    historyIdBefore: row.history_id_before,
    historyIdAfter: row.history_id_after,
    fallbackUsed: Boolean(row.fallback_used),
    messagesScanned: row.messages_scanned,
    messagesMatched: row.messages_matched,
    servicesFound: row.services_found,
    newServices: row.new_services,
    changedServices: row.changed_services,
    errorCode: row.error_code,
    errorDetail: row.error_detail,
    startedAt: row.started_at,
    completedAt: row.completed_at,
    createdAt: row.created_at,
  };
}

function discoveryRecord(row: DiscoveryRow): EmailDiscoveryRecord {
  return {
    id: row.id,
    ownerId: row.owner_id,
    accountId: row.account_id,
    serviceKey: row.service_key,
    serviceName: row.service_name,
    category: row.category,
    websiteUrl: row.website_url,
    integrationId: row.integration_id,
    discoveryStatus: row.discovery_status,
    confidence: row.confidence,
    evidenceCategories: parseJsonArray<EmailEvidenceCategory>(row.evidence_categories_json),
    firstDiscoveredAt: row.first_discovered_at,
    lastEvidenceAt: row.last_evidence_at,
    lastEmailAt: row.last_email_at,
    emailCount: row.email_count,
    evidenceSummary: row.evidence_summary,
    confirmedAt: row.confirmed_at,
    dismissedAt: row.dismissed_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function evidenceRecord(row: EvidenceRow): EmailEvidenceRecord {
  return {
    id: row.id,
    ownerId: row.owner_id,
    accountId: row.account_id,
    discoveryId: row.discovery_id,
    scanId: row.scan_id,
    messageId: row.message_id,
    threadId: row.thread_id,
    senderDomain: row.sender_domain,
    receivedAt: row.received_at,
    evidenceCategory: row.evidence_category,
    confidence: row.confidence,
    reasonCode: row.reason_code,
    subjectHash: row.subject_hash,
    createdAt: row.created_at,
  };
}

export interface EmailRepositoryOptions {
  db?: DatabaseSync;
  now?: () => string;
  generateId?: () => string;
}

export function createEmailRepository(options: EmailRepositoryOptions = {}): EmailRepository {
  const db = options.db ?? getDatabase();
  const now = options.now ?? (() => new Date().toISOString());
  const generateId = options.generateId ?? (() => crypto.randomUUID());

  function readAccount(ownerId: string, accountId: string): EmailAccountRecord | null {
    const row = db
      .prepare('SELECT * FROM email_accounts WHERE owner_id = ? AND id = ?')
      .get(ownerId, accountId) as AccountRow | undefined;
    return row ? accountRecord(row) : null;
  }

  function readScan(ownerId: string, scanId: string): EmailScanRecord | null {
    const row = db
      .prepare('SELECT * FROM email_discovery_scans WHERE owner_id = ? AND id = ?')
      .get(ownerId, scanId) as ScanRow | undefined;
    return row ? scanRecord(row) : null;
  }

  function readDiscovery(ownerId: string, discoveryId: string): EmailDiscoveryRecord | null {
    const row = db
      .prepare('SELECT * FROM email_discovered_services WHERE owner_id = ? AND id = ?')
      .get(ownerId, discoveryId) as DiscoveryRow | undefined;
    return row ? discoveryRecord(row) : null;
  }

  return {
    async listAccounts(ownerId) {
      const rows = db
        .prepare('SELECT * FROM email_accounts WHERE owner_id = ? ORDER BY connected_at DESC')
        .all(ownerId) as unknown as AccountRow[];
      return rows.map(accountRecord);
    },

    async getAccount(ownerId, accountId) {
      return readAccount(ownerId, accountId);
    },

    async getAccountBySubject(ownerId, provider, accountSubject) {
      const row = db
        .prepare(
          'SELECT * FROM email_accounts WHERE owner_id = ? AND provider = ? AND account_subject = ?',
        )
        .get(ownerId, provider, accountSubject) as AccountRow | undefined;
      return row ? accountRecord(row) : null;
    },

    async saveAccount(input) {
      db.prepare(
        `INSERT INTO email_accounts
           (id, owner_id, provider, account_subject, email_address, display_name, scopes,
            token_ciphertext, token_expires_at, status, history_id, last_scan_at,
            last_verified_at, last_error_code, scan_frequency, lookback_days, retention_days,
            schedule_id, connected_at, updated_at, revoked_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, NULL, ?, ?, NULL)
         ON CONFLICT(owner_id, provider, account_subject) DO UPDATE SET
           email_address = excluded.email_address,
           display_name = excluded.display_name,
           scopes = excluded.scopes,
           token_ciphertext = excluded.token_ciphertext,
           token_expires_at = excluded.token_expires_at,
           status = excluded.status,
           history_id = excluded.history_id,
           last_verified_at = excluded.last_verified_at,
           last_error_code = excluded.last_error_code,
           scan_frequency = excluded.scan_frequency,
           lookback_days = excluded.lookback_days,
           retention_days = excluded.retention_days,
           updated_at = excluded.updated_at,
           revoked_at = NULL`,
      ).run(
        input.id,
        input.ownerId,
        input.provider,
        input.accountSubject,
        input.emailAddress,
        input.displayName,
        input.scopes,
        input.tokenCiphertext,
        input.tokenExpiresAt,
        input.status,
        input.historyId,
        input.lastVerifiedAt,
        input.lastErrorCode,
        input.scanFrequency,
        input.lookbackDays,
        input.retentionDays,
        now(),
        now(),
      );
      const saved = readAccount(input.ownerId, input.id);
      if (saved) return saved;
      const bySubject = await this.getAccountBySubject(
        input.ownerId,
        input.provider,
        input.accountSubject,
      );
      if (!bySubject) throw new Error('Email account could not be read back.');
      return bySubject;
    },

    async updateAccount(ownerId, accountId, patch) {
      const sets: string[] = [];
      const values: (string | number | null)[] = [];
      const add = (column: string, value: string | number | null): void => {
        sets.push(`${column} = ?`);
        values.push(value);
      };
      if (patch.tokenCiphertext !== undefined) add('token_ciphertext', patch.tokenCiphertext);
      if (patch.tokenExpiresAt !== undefined) add('token_expires_at', patch.tokenExpiresAt);
      if (patch.status !== undefined) add('status', patch.status);
      if (patch.scopes !== undefined) add('scopes', patch.scopes);
      if (patch.historyId !== undefined) add('history_id', patch.historyId);
      if (patch.lastScanAt !== undefined) add('last_scan_at', patch.lastScanAt);
      if (patch.lastVerifiedAt !== undefined) add('last_verified_at', patch.lastVerifiedAt);
      if (patch.lastErrorCode !== undefined) add('last_error_code', patch.lastErrorCode);
      if (patch.scanFrequency !== undefined) add('scan_frequency', patch.scanFrequency);
      if (patch.lookbackDays !== undefined) add('lookback_days', patch.lookbackDays);
      if (patch.retentionDays !== undefined) add('retention_days', patch.retentionDays);
      if (patch.scheduleId !== undefined) add('schedule_id', patch.scheduleId);
      if (patch.revokedAt !== undefined) add('revoked_at', patch.revokedAt);
      add('updated_at', now());
      values.push(ownerId, accountId);
      db.prepare(`UPDATE email_accounts SET ${sets.join(', ')} WHERE owner_id = ? AND id = ?`).run(
        ...values,
      );
      const updated = readAccount(ownerId, accountId);
      if (!updated) throw new Error('Email account was not found after update.');
      return updated;
    },

    async deleteAccount(ownerId, accountId) {
      db.prepare('DELETE FROM email_accounts WHERE owner_id = ? AND id = ?').run(
        ownerId,
        accountId,
      );
    },

    async createScan(input) {
      db.prepare(
        `INSERT INTO email_discovery_scans
           (id, owner_id, account_id, status, trigger, mode, job_id, history_id_before,
            history_id_after, fallback_used, messages_scanned, messages_matched, services_found,
            new_services, changed_services, error_code, error_detail, started_at, completed_at,
            created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, 0, 0, 0, 0, 0, 0, NULL, NULL, ?, NULL, ?)`,
      ).run(
        input.id,
        input.ownerId,
        input.accountId,
        input.status,
        input.trigger,
        input.mode,
        input.jobId,
        input.historyIdBefore,
        input.startedAt,
        input.createdAt,
      );
      const created = readScan(input.ownerId, input.id);
      if (!created) throw new Error('Email scan could not be read back.');
      return created;
    },

    async updateScan(ownerId, scanId, patch) {
      const sets: string[] = [];
      const values: (string | number | null)[] = [];
      const add = (column: string, value: string | number | null): void => {
        sets.push(`${column} = ?`);
        values.push(value);
      };
      if (patch.status !== undefined) add('status', patch.status);
      if (patch.historyIdAfter !== undefined) add('history_id_after', patch.historyIdAfter);
      if (patch.fallbackUsed !== undefined) add('fallback_used', patch.fallbackUsed ? 1 : 0);
      if (patch.messagesScanned !== undefined) add('messages_scanned', patch.messagesScanned);
      if (patch.messagesMatched !== undefined) add('messages_matched', patch.messagesMatched);
      if (patch.servicesFound !== undefined) add('services_found', patch.servicesFound);
      if (patch.newServices !== undefined) add('new_services', patch.newServices);
      if (patch.changedServices !== undefined) add('changed_services', patch.changedServices);
      if (patch.errorCode !== undefined) add('error_code', patch.errorCode);
      if (patch.errorDetail !== undefined) add('error_detail', patch.errorDetail);
      if (patch.completedAt !== undefined) add('completed_at', patch.completedAt);
      if (sets.length === 0) return readScan(ownerId, scanId);
      values.push(ownerId, scanId);
      db.prepare(
        `UPDATE email_discovery_scans SET ${sets.join(', ')} WHERE owner_id = ? AND id = ?`,
      ).run(...values);
      return readScan(ownerId, scanId);
    },

    async activeScan(ownerId, accountId) {
      const row = db
        .prepare(
          `SELECT * FROM email_discovery_scans
           WHERE owner_id = ? AND account_id = ? AND status IN ('queued', 'running')
           ORDER BY created_at DESC LIMIT 1`,
        )
        .get(ownerId, accountId) as ScanRow | undefined;
      return row ? scanRecord(row) : null;
    },

    async listScans(ownerId, limit = 30) {
      const rows = db
        .prepare(
          `SELECT * FROM email_discovery_scans WHERE owner_id = ?
           ORDER BY created_at DESC LIMIT ?`,
        )
        .all(ownerId, Math.min(Math.max(limit, 1), 100)) as unknown as ScanRow[];
      return rows.map(scanRecord);
    },

    async listDiscoveries(ownerId) {
      const rows = db
        .prepare(
          `SELECT * FROM email_discovered_services WHERE owner_id = ?
           ORDER BY updated_at DESC`,
        )
        .all(ownerId) as unknown as DiscoveryRow[];
      return rows.map(discoveryRecord);
    },

    async getDiscovery(ownerId, discoveryId) {
      return readDiscovery(ownerId, discoveryId);
    },

    async upsertDiscovery(input) {
      const existing = db
        .prepare(
          `SELECT * FROM email_discovered_services
           WHERE owner_id = ? AND account_id = ? AND service_key = ?`,
        )
        .get(input.ownerId, input.accountId, input.serviceKey) as DiscoveryRow | undefined;
      if (!existing) {
        db.prepare(
          `INSERT INTO email_discovered_services
             (id, owner_id, account_id, service_key, service_name, category, website_url,
              integration_id, discovery_status, confidence, evidence_categories_json,
              first_discovered_at, last_evidence_at, last_email_at, email_count, evidence_summary,
              confirmed_at, dismissed_at, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?)`,
        ).run(
          input.id,
          input.ownerId,
          input.accountId,
          input.serviceKey,
          input.serviceName,
          input.category,
          input.websiteUrl,
          input.integrationId,
          input.discoveryStatus,
          input.confidence,
          JSON.stringify(input.evidenceCategories),
          input.firstDiscoveredAt,
          input.lastEvidenceAt,
          input.lastEmailAt,
          Math.max(input.emailCountDelta, 0),
          input.evidenceSummary,
          input.updatedAt,
          input.updatedAt,
        );
        const created = readDiscovery(input.ownerId, input.id);
        if (!created) throw new Error('Email discovery could not be read back.');
        return { record: created, created: true, changed: true };
      }

      const categories = [
        ...new Set([
          ...parseJsonArray<EmailEvidenceCategory>(existing.evidence_categories_json),
          ...input.evidenceCategories,
        ]),
      ];
      const confidence =
        ['strong', 'likely', 'possible', 'unverified'].indexOf(input.confidence) <
        ['strong', 'likely', 'possible', 'unverified'].indexOf(existing.confidence)
          ? input.confidence
          : existing.confidence;
      const lastEmailAt =
        existing.last_email_at && input.lastEmailAt
          ? existing.last_email_at > input.lastEmailAt
            ? existing.last_email_at
            : input.lastEmailAt
          : (existing.last_email_at ?? input.lastEmailAt);
      const nextCount = existing.email_count + Math.max(input.emailCountDelta, 0);
      const changed =
        nextCount > existing.email_count ||
        confidence !== existing.confidence ||
        categories.length !==
          parseJsonArray<EmailEvidenceCategory>(existing.evidence_categories_json).length;
      db.prepare(
        `UPDATE email_discovered_services SET
           service_name = ?, category = ?, website_url = ?, integration_id = ?,
           confidence = ?, evidence_categories_json = ?, last_evidence_at = ?, last_email_at = ?,
           email_count = ?, evidence_summary = ?, updated_at = ?
         WHERE owner_id = ? AND id = ?`,
      ).run(
        input.serviceName,
        input.category,
        input.websiteUrl,
        input.integrationId,
        confidence,
        JSON.stringify(categories),
        input.lastEvidenceAt,
        lastEmailAt,
        nextCount,
        input.evidenceSummary,
        input.updatedAt,
        input.ownerId,
        existing.id,
      );
      const updated = readDiscovery(input.ownerId, existing.id);
      if (!updated) throw new Error('Email discovery could not be read back.');
      return { record: updated, created: false, changed };
    },

    async updateDiscoveryStatus(ownerId, discoveryId, status) {
      const timestamp = now();
      db.prepare(
        `UPDATE email_discovered_services SET
           discovery_status = ?,
           confirmed_at = CASE WHEN ? = 'confirmed' THEN ? ELSE confirmed_at END,
           dismissed_at = CASE WHEN ? = 'dismissed' THEN ? ELSE dismissed_at END,
           updated_at = ?
         WHERE owner_id = ? AND id = ?`,
      ).run(status, status, timestamp, status, timestamp, timestamp, ownerId, discoveryId);
      return readDiscovery(ownerId, discoveryId);
    },

    async createEvidence(input) {
      const result = db
        .prepare(
          `INSERT OR IGNORE INTO email_discovery_evidence
             (id, owner_id, account_id, discovery_id, scan_id, message_id, thread_id,
              sender_domain, received_at, evidence_category, confidence, reason_code,
              subject_hash, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          input.id,
          input.ownerId,
          input.accountId,
          input.discoveryId,
          input.scanId,
          input.messageId,
          input.threadId,
          input.senderDomain,
          input.receivedAt,
          input.evidenceCategory,
          input.confidence,
          input.reasonCode,
          input.subjectHash,
          input.createdAt,
        );
      if (Number(result.changes) === 0) return { created: false, record: null };
      const row = db
        .prepare('SELECT * FROM email_discovery_evidence WHERE id = ?')
        .get(input.id) as EvidenceRow | undefined;
      return { created: true, record: row ? evidenceRecord(row) : null };
    },

    async countEvidence(ownerId, discoveryId) {
      const row = db
        .prepare(
          `SELECT COUNT(*) AS count FROM email_discovery_evidence
           WHERE owner_id = ? AND discovery_id = ?`,
        )
        .get(ownerId, discoveryId) as { count: number } | undefined;
      return Number(row?.count ?? 0);
    },

    async pruneAccount(ownerId, accountId, before) {
      const evidence = db
        .prepare(
          `DELETE FROM email_discovery_evidence
           WHERE owner_id = ? AND account_id = ? AND created_at < ?`,
        )
        .run(ownerId, accountId, before);
      const discoveries = db
        .prepare(
          `DELETE FROM email_discovered_services
           WHERE owner_id = ? AND account_id = ?
             AND NOT EXISTS (
               SELECT 1 FROM email_discovery_evidence e
               WHERE e.owner_id = email_discovered_services.owner_id
                 AND e.discovery_id = email_discovered_services.id
             )`,
        )
        .run(ownerId, accountId);
      return {
        removedEvidence: Number(evidence.changes),
        removedDiscoveries: Number(discoveries.changes),
      };
    },

    async prune(ownerId, before) {
      const evidence = db
        .prepare('DELETE FROM email_discovery_evidence WHERE owner_id = ? AND created_at < ?')
        .run(ownerId, before);
      const discoveries = db
        .prepare(
          `DELETE FROM email_discovered_services
           WHERE owner_id = ?
             AND NOT EXISTS (
               SELECT 1 FROM email_discovery_evidence e
               WHERE e.owner_id = email_discovered_services.owner_id
                 AND e.discovery_id = email_discovered_services.id
             )`,
        )
        .run(ownerId);
      return {
        removedEvidence: Number(evidence.changes),
        removedDiscoveries: Number(discoveries.changes),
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

let repository: EmailRepository | null = null;

export function getEmailRepository(): EmailRepository {
  repository ??= createEmailRepository();
  return repository;
}

export function resetEmailRepositoryForTests(): void {
  repository = null;
}
