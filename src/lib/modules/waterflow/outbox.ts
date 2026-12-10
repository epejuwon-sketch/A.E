/* eslint-disable @typescript-eslint/require-await -- node:sqlite is synchronous. */
import type { DatabaseSync } from 'node:sqlite';

import { getDatabase } from '@/lib/db';
import { logger } from '@/lib/platform/logger';

import type { WaterflowEnvelope } from './events';

export type OutboxStatus = 'pending' | 'delivering' | 'delivered' | 'failed' | 'dead_letter';

export interface OutboxRecord {
  eventId: string;
  ownerId: string;
  topic: string;
  source: string;
  destinationModule: string | null;
  jobId: string | null;
  occurredAt: string;
  payload: Record<string, unknown>;
  status: OutboxStatus;
  attemptCount: number;
  nextAttemptAt: string;
  lastError: string | null;
  deliveredAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface OutboxListResult {
  items: OutboxRecord[];
  total: number;
}

export interface OutboxStorageStatus {
  state: 'ready' | 'error';
  detail: string;
  pending: number;
  deadLettered: number;
  delivered: number;
}

export interface OutboxRepository {
  record(
    envelope: WaterflowEnvelope,
    options?: { ownerId?: string; jobId?: string | null },
  ): Promise<string | null>;
  markDelivered(eventId: string): Promise<void>;
  markFailed(eventId: string, detail: string): Promise<void>;
  listDue(limit: number, now?: string): Promise<OutboxRecord[]>;
  listForOwner(
    ownerId: string,
    options?: { limit?: number; jobId?: string | null },
  ): Promise<OutboxListResult>;
  get(ownerId: string, eventId: string): Promise<OutboxRecord | null>;
  describe(): Promise<OutboxStorageStatus>;
  recoverDelivering(olderThan: string): Promise<number>;
  prune(deliveredBefore: string, deadLetterBefore: string): Promise<number>;
}

const SENSITIVE_KEY =
  /(pass(word)?|secret|token|api[-_]?key|authorization|cookie|credential|private[-_]?key)/i;
const SECRET_PATTERN = /\bAIza[0-9A-Za-z_-]{20,}\b|\bBearer\s+[A-Za-z0-9._~+/=-]{12,}\b/g;
const MAX_PAYLOAD_BYTES = 32_768;
const MAX_ATTEMPTS = 5;

function sanitize(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') {
    return value.replace(SECRET_PATTERN, '[redacted]').slice(0, 2_000);
  }
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (depth >= 5) return '[truncated]';
  if (Array.isArray(value)) return value.slice(0, 50).map((entry) => sanitize(entry, depth + 1));
  if (typeof value === 'object') {
    const output: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      output[key] = SENSITIVE_KEY.test(key) ? '[redacted]' : sanitize(entry, depth + 1);
    }
    return output;
  }
  return '[unserialisable]';
}

function ownerFromPayload(payload: Record<string, unknown>): string {
  return typeof payload.ownerId === 'string' && payload.ownerId.length <= 128
    ? payload.ownerId
    : 'owner';
}

function jobFromPayload(payload: Record<string, unknown>): string | null {
  return typeof payload.jobId === 'string' && payload.jobId.length <= 128 ? payload.jobId : null;
}

function destinationFromPayload(payload: Record<string, unknown>): string | null {
  return typeof payload.destinationModule === 'string' && payload.destinationModule.length <= 100
    ? payload.destinationModule
    : null;
}

interface OutboxRow {
  event_id: string;
  owner_id: string;
  topic: string;
  source: string;
  destination_module: string | null;
  job_id: string | null;
  occurred_at: string;
  payload_json: string;
  status: OutboxStatus;
  attempt_count: number;
  next_attempt_at: string;
  last_error: string | null;
  delivered_at: string | null;
  created_at: string;
  updated_at: string;
}

function parseJson(value: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(value);
    return typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function toRecord(row: OutboxRow): OutboxRecord {
  return {
    eventId: row.event_id,
    ownerId: row.owner_id,
    topic: row.topic,
    source: row.source,
    destinationModule: row.destination_module,
    jobId: row.job_id,
    occurredAt: row.occurred_at,
    payload: parseJson(row.payload_json),
    status: row.status,
    attemptCount: Number(row.attempt_count),
    nextAttemptAt: row.next_attempt_at,
    lastError: row.last_error,
    deliveredAt: row.delivered_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export interface OutboxRepositoryOptions {
  db?: DatabaseSync;
  now?: () => string;
}

export function createOutboxRepository(options: OutboxRepositoryOptions = {}): OutboxRepository {
  const db = options.db ?? getDatabase();
  const now = options.now ?? (() => new Date().toISOString());

  function markDelivered(eventId: string): void {
    const at = now();
    db.prepare(
      `UPDATE waterflow_outbox
       SET status = 'delivered', delivered_at = ?, last_error = NULL, updated_at = ?
       WHERE event_id = ?`,
    ).run(at, at, eventId);
  }

  return {
    async record(envelope, recordOptions = {}) {
      const payload = sanitize(envelope.payload) as Record<string, unknown>;
      let serialized: string;
      try {
        serialized = JSON.stringify(payload);
      } catch {
        logger.warn('waterflow.outbox_payload_unserialisable', { topic: envelope.topic });
        return null;
      }
      if (Buffer.byteLength(serialized, 'utf8') > MAX_PAYLOAD_BYTES) {
        logger.warn('waterflow.outbox_payload_too_large', {
          topic: envelope.topic,
          bytes: Buffer.byteLength(serialized, 'utf8'),
        });
        return null;
      }

      const at = now();
      const ownerId = recordOptions.ownerId ?? ownerFromPayload(payload);
      const jobId = recordOptions.jobId ?? jobFromPayload(payload);
      db.prepare(
        `INSERT OR IGNORE INTO waterflow_outbox
           (event_id, owner_id, topic, source, destination_module, job_id, occurred_at,
            payload_json, status, attempt_count, next_attempt_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', 0, ?, ?, ?)`,
      ).run(
        envelope.id,
        ownerId,
        envelope.topic,
        envelope.source,
        destinationFromPayload(payload),
        jobId,
        envelope.occurredAt,
        serialized,
        at,
        at,
        at,
      );
      return envelope.id;
    },

    async markDelivered(eventId) {
      markDelivered(eventId);
    },

    async markFailed(eventId, detail) {
      const row = db
        .prepare('SELECT attempt_count, next_attempt_at FROM waterflow_outbox WHERE event_id = ?')
        .get(eventId) as { attempt_count: number; next_attempt_at: string } | undefined;
      if (!row) return;
      const attempts = Number(row.attempt_count) + 1;
      const at = now();
      const dead = attempts >= MAX_ATTEMPTS;
      const next = new Date(
        Date.parse(at) + Math.min(60 * 60_000, 2 ** attempts * 30_000),
      ).toISOString();
      db.prepare(
        `UPDATE waterflow_outbox
         SET status = ?, attempt_count = ?, next_attempt_at = ?, last_error = ?, updated_at = ?
         WHERE event_id = ?`,
      ).run(dead ? 'dead_letter' : 'failed', attempts, next, detail.slice(0, 500), at, eventId);
    },

    async listDue(limit, at = now()) {
      const rows = db
        .prepare(
          `SELECT * FROM waterflow_outbox
           WHERE status IN ('pending', 'failed') AND next_attempt_at <= ?
           ORDER BY next_attempt_at ASC LIMIT ?`,
        )
        .all(at, Math.min(100, Math.max(1, limit))) as unknown as OutboxRow[];
      return rows.map(toRecord);
    },

    async listForOwner(ownerId, listOptions = {}) {
      const limit = Math.min(100, Math.max(1, listOptions.limit ?? 50));
      const where = listOptions.jobId ? 'owner_id = ? AND job_id = ?' : 'owner_id = ?';
      const params = listOptions.jobId ? [ownerId, listOptions.jobId] : [ownerId];
      const items = db
        .prepare(`SELECT * FROM waterflow_outbox WHERE ${where} ORDER BY occurred_at DESC LIMIT ?`)
        .all(...params, limit) as unknown as OutboxRow[];
      const total = db
        .prepare(`SELECT COUNT(*) AS count FROM waterflow_outbox WHERE ${where}`)
        .get(...params) as { count: number };
      return { items: items.map(toRecord), total: Number(total.count) };
    },

    async get(ownerId, eventId) {
      const row = db
        .prepare('SELECT * FROM waterflow_outbox WHERE owner_id = ? AND event_id = ?')
        .get(ownerId, eventId) as OutboxRow | undefined;
      return row ? toRecord(row) : null;
    },

    async describe() {
      try {
        const counts = db
          .prepare(
            `SELECT
               SUM(CASE WHEN status IN ('pending', 'failed', 'delivering') THEN 1 ELSE 0 END) AS pending,
               SUM(CASE WHEN status = 'dead_letter' THEN 1 ELSE 0 END) AS dead_lettered,
               SUM(CASE WHEN status = 'delivered' THEN 1 ELSE 0 END) AS delivered
             FROM waterflow_outbox`,
          )
          .get() as {
          pending: number | null;
          dead_lettered: number | null;
          delivered: number | null;
        };
        return {
          state: 'ready',
          detail: 'Durable Waterflow outbox is writable.',
          pending: Number(counts.pending ?? 0),
          deadLettered: Number(counts.dead_lettered ?? 0),
          delivered: Number(counts.delivered ?? 0),
        };
      } catch {
        return {
          state: 'error',
          detail: 'Durable Waterflow outbox could not be read.',
          pending: 0,
          deadLettered: 0,
          delivered: 0,
        };
      }
    },

    async recoverDelivering(olderThan) {
      const result = db
        .prepare(
          `UPDATE waterflow_outbox
           SET status = 'failed', last_error = 'delivery interrupted', updated_at = ?
           WHERE status = 'delivering' AND updated_at <= ?`,
        )
        .run(now(), olderThan);
      return Number(result.changes ?? 0);
    },

    async prune(deliveredBefore, deadLetterBefore) {
      const result = db
        .prepare(
          `DELETE FROM waterflow_outbox
           WHERE (status = 'delivered' AND delivered_at <= ?)
              OR (status = 'dead_letter' AND updated_at <= ?)`,
        )
        .run(deliveredBefore, deadLetterBefore);
      return Number(result.changes ?? 0);
    },
  };
}

let defaultRepository: OutboxRepository | null = null;

export function getOutboxRepository(): OutboxRepository {
  defaultRepository ??= createOutboxRepository();
  return defaultRepository;
}

export function resetOutboxRepositoryForTests(): void {
  defaultRepository = null;
}
