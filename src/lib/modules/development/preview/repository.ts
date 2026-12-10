/* eslint-disable @typescript-eslint/require-await -- node:sqlite is synchronous; the contract stays Promise-based. */
import type { DatabaseSync } from 'node:sqlite';

import { getDatabase } from '@/lib/db';

import type {
  PreviewAccessRecord,
  PreviewHealthCheck,
  PreviewRecord,
  PreviewRepository,
  PreviewState,
  PreviewVerificationReport,
  PreviewVerificationState,
} from './types';

interface PreviewRow {
  id: string;
  owner_id: string;
  workspace_id: string;
  project_identifier: string;
  task_id: string | null;
  plan_id: string | null;
  provider_id: string;
  runtime_identifier: string | null;
  internal_port: number | null;
  public_route: string | null;
  access_policy_json: string;
  state: PreviewState;
  health_status: PreviewRecord['healthStatus'];
  build_json: string;
  verification_json: string;
  resource_limits_json: string;
  failure_reason: string | null;
  idempotency_key: string | null;
  correlation_id: string;
  created_at: string;
  updated_at: string;
  last_activity_at: string;
  started_at: string | null;
  stopped_at: string | null;
  expires_at: string;
  cleaned_at: string | null;
}

interface AccessRow {
  token_hash: string;
  preview_id: string;
  owner_id: string;
  created_at: string;
  expires_at: string;
  revoked_at: string | null;
}

interface HealthRow {
  id: string;
  preview_id: string;
  owner_id: string;
  checked_at: string;
  state: PreviewHealthCheck['state'];
  http_status: number | null;
  latency_ms: number | null;
  detail: string;
}

interface VerificationRow {
  status: PreviewVerificationState;
  report_json: string;
  screenshot_path: string | null;
  screenshot_hash: string | null;
  created_at: string;
}

const ACTIVE_STATES = "('queued','building','starting','running','healthy','unhealthy')";

function parseJson<T>(value: string, fallback: T): T {
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

function toPreview(row: PreviewRow): PreviewRecord {
  return {
    id: row.id,
    ownerId: row.owner_id,
    workspaceId: row.workspace_id,
    projectIdentifier: row.project_identifier,
    taskId: row.task_id,
    planId: row.plan_id,
    providerId: row.provider_id,
    runtimeIdentifier: row.runtime_identifier,
    internalPort: row.internal_port === null ? null : Number(row.internal_port),
    publicRoute: row.public_route,
    accessPolicy: parseJson(row.access_policy_json, {
      ownerOnly: true as const,
      tokenRequired: true as const,
      methods: ['GET', 'HEAD'] as ['GET', 'HEAD'],
    }),
    state: row.state,
    healthStatus: row.health_status,
    build: parseJson(row.build_json, {
      state: 'not_required' as const,
      commandId: null,
      processId: null,
      outputDir: '',
      exitCode: null,
      detail: '',
      completedAt: null,
    }),
    verification: parseJson<PreviewVerificationReport | null>(row.verification_json, null),
    resourceLimits: parseJson(row.resource_limits_json, {
      memoryMb: 256,
      cpuLimit: 0.5,
      pidsLimit: 64,
      diskMb: 256,
      ttlMinutes: 60,
      startupTimeoutMs: 20_000,
      healthTimeoutMs: 5_000,
    }),
    failureReason: row.failure_reason,
    idempotencyKey: row.idempotency_key,
    correlationId: row.correlation_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lastActivityAt: row.last_activity_at,
    startedAt: row.started_at,
    stoppedAt: row.stopped_at,
    expiresAt: row.expires_at,
    cleanedAt: row.cleaned_at,
  };
}

function toHealth(row: HealthRow): PreviewHealthCheck {
  return {
    id: row.id,
    previewId: row.preview_id,
    ownerId: row.owner_id,
    checkedAt: row.checked_at,
    state: row.state,
    httpStatus: row.http_status === null ? null : Number(row.http_status),
    latencyMs: row.latency_ms === null ? null : Number(row.latency_ms),
    detail: row.detail,
  };
}

export function createSqlitePreviewRepository(
  options: { db?: DatabaseSync } = {},
): PreviewRepository {
  const db = options.db ?? getDatabase();

  return {
    async createPreview(input): Promise<PreviewRecord> {
      db.prepare(
        `INSERT INTO development_previews (
          id, owner_id, workspace_id, project_identifier, task_id, plan_id, provider_id,
          runtime_identifier, internal_port, public_route, access_policy_json, state,
          health_status, build_json, verification_json, resource_limits_json, failure_reason,
          idempotency_key, correlation_id, created_at, updated_at, last_activity_at,
          started_at, stopped_at, expires_at, cleaned_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        input.id,
        input.ownerId,
        input.workspaceId,
        input.projectIdentifier,
        input.taskId,
        input.planId,
        input.providerId,
        input.runtimeIdentifier,
        input.internalPort,
        input.publicRoute,
        JSON.stringify(input.accessPolicy),
        input.state,
        input.healthStatus,
        JSON.stringify(input.build),
        JSON.stringify(input.verification),
        JSON.stringify(input.resourceLimits),
        input.failureReason,
        input.idempotencyKey,
        input.correlationId,
        input.createdAt,
        input.updatedAt,
        input.lastActivityAt,
        input.startedAt,
        input.stoppedAt,
        input.expiresAt,
        input.cleanedAt,
      );
      return input;
    },

    async getPreview(ownerId, previewId): Promise<PreviewRecord | null> {
      const row = db
        .prepare('SELECT * FROM development_previews WHERE owner_id = ? AND id = ?')
        .get(ownerId, previewId) as PreviewRow | undefined;
      return row ? toPreview(row) : null;
    },

    async findByIdempotency(ownerId, key): Promise<PreviewRecord | null> {
      const row = db
        .prepare('SELECT * FROM development_previews WHERE owner_id = ? AND idempotency_key = ?')
        .get(ownerId, key) as PreviewRow | undefined;
      return row ? toPreview(row) : null;
    },

    async findActiveForWorkspace(ownerId, workspaceId): Promise<PreviewRecord | null> {
      const row = db
        .prepare(
          `SELECT * FROM development_previews
           WHERE owner_id = ? AND workspace_id = ? AND state IN ${ACTIVE_STATES}
           ORDER BY created_at DESC LIMIT 1`,
        )
        .get(ownerId, workspaceId) as PreviewRow | undefined;
      return row ? toPreview(row) : null;
    },

    async listPreviews(ownerId, listOptions = {}) {
      const clauses = ['owner_id = ?'];
      const values: Array<string | number> = [ownerId];
      if (listOptions.workspaceId) {
        clauses.push('workspace_id = ?');
        values.push(listOptions.workspaceId);
      }
      if (listOptions.state) {
        clauses.push('state = ?');
        values.push(listOptions.state);
      }
      const where = clauses.join(' AND ');
      const limit = Math.min(100, Math.max(1, listOptions.limit ?? 30));
      const rows = db
        .prepare(
          `SELECT * FROM development_previews WHERE ${where} ORDER BY created_at DESC LIMIT ?`,
        )
        .all(...values, limit) as unknown as PreviewRow[];
      const total = db
        .prepare(`SELECT COUNT(*) AS count FROM development_previews WHERE ${where}`)
        .get(...values) as { count: number };
      return { items: rows.map(toPreview), total: Number(total.count) };
    },

    async listAllActive(limit = 100): Promise<PreviewRecord[]> {
      const rows = db
        .prepare(
          `SELECT * FROM development_previews WHERE state IN ${ACTIVE_STATES}
           ORDER BY created_at ASC LIMIT ?`,
        )
        .all(Math.min(500, Math.max(1, limit))) as unknown as PreviewRow[];
      return rows.map(toPreview);
    },

    async updatePreview(ownerId, previewId, patch): Promise<PreviewRecord | null> {
      const columns: string[] = [];
      const values: Array<string | number | null> = [];
      const add = (column: string, value: string | number | null) => {
        columns.push(`${column} = ?`);
        values.push(value);
      };
      if (patch.projectIdentifier !== undefined) add('project_identifier', patch.projectIdentifier);
      if (patch.taskId !== undefined) add('task_id', patch.taskId);
      if (patch.planId !== undefined) add('plan_id', patch.planId);
      if (patch.providerId !== undefined) add('provider_id', patch.providerId);
      if (patch.runtimeIdentifier !== undefined) add('runtime_identifier', patch.runtimeIdentifier);
      if (patch.internalPort !== undefined) add('internal_port', patch.internalPort);
      if (patch.publicRoute !== undefined) add('public_route', patch.publicRoute);
      if (patch.state !== undefined) add('state', patch.state);
      if (patch.healthStatus !== undefined) add('health_status', patch.healthStatus);
      if (patch.build !== undefined) add('build_json', JSON.stringify(patch.build));
      if (patch.verification !== undefined)
        add('verification_json', JSON.stringify(patch.verification));
      if (patch.resourceLimits !== undefined)
        add('resource_limits_json', JSON.stringify(patch.resourceLimits));
      if (patch.failureReason !== undefined) add('failure_reason', patch.failureReason);
      if (patch.idempotencyKey !== undefined) add('idempotency_key', patch.idempotencyKey);
      if (patch.correlationId !== undefined) add('correlation_id', patch.correlationId);
      if (patch.updatedAt !== undefined) add('updated_at', patch.updatedAt);
      if (patch.lastActivityAt !== undefined) add('last_activity_at', patch.lastActivityAt);
      if (patch.startedAt !== undefined) add('started_at', patch.startedAt);
      if (patch.stoppedAt !== undefined) add('stopped_at', patch.stoppedAt);
      if (patch.expiresAt !== undefined) add('expires_at', patch.expiresAt);
      if (patch.cleanedAt !== undefined) add('cleaned_at', patch.cleanedAt);
      if (columns.length === 0) return this.getPreview(ownerId, previewId);
      values.push(ownerId, previewId);
      db.prepare(
        `UPDATE development_previews SET ${columns.join(', ')} WHERE owner_id = ? AND id = ?`,
      ).run(...values);
      return this.getPreview(ownerId, previewId);
    },

    async createAccess(input): Promise<void> {
      db.prepare(
        `INSERT INTO development_preview_access
         (token_hash, preview_id, owner_id, created_at, expires_at, revoked_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      ).run(
        input.tokenHash,
        input.previewId,
        input.ownerId,
        input.createdAt,
        input.expiresAt,
        input.revokedAt,
      );
    },

    async findAccess(tokenHash): Promise<PreviewAccessRecord | null> {
      const row = db
        .prepare('SELECT * FROM development_preview_access WHERE token_hash = ?')
        .get(tokenHash) as AccessRow | undefined;
      if (!row) return null;
      return {
        tokenHash: row.token_hash,
        previewId: row.preview_id,
        ownerId: row.owner_id,
        createdAt: row.created_at,
        expiresAt: row.expires_at,
        revokedAt: row.revoked_at,
      };
    },

    async revokeAccess(previewId, at): Promise<void> {
      db.prepare(
        `UPDATE development_preview_access SET revoked_at = ?
         WHERE preview_id = ? AND revoked_at IS NULL`,
      ).run(at, previewId);
    },

    async revokeAccessToken(tokenHash, at): Promise<void> {
      db.prepare(
        `UPDATE development_preview_access SET revoked_at = ?
         WHERE token_hash = ? AND revoked_at IS NULL`,
      ).run(at, tokenHash);
    },

    async addHealthCheck(input): Promise<void> {
      db.prepare(
        `INSERT INTO development_preview_health
         (id, preview_id, owner_id, checked_at, state, http_status, latency_ms, detail)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        input.id,
        input.previewId,
        input.ownerId,
        input.checkedAt,
        input.state,
        input.httpStatus,
        input.latencyMs,
        input.detail,
      );
    },

    async listHealthChecks(ownerId, previewId, limit = 20): Promise<PreviewHealthCheck[]> {
      const rows = db
        .prepare(
          `SELECT * FROM development_preview_health
           WHERE owner_id = ? AND preview_id = ? ORDER BY checked_at DESC LIMIT ?`,
        )
        .all(ownerId, previewId, Math.min(100, Math.max(1, limit))) as unknown as HealthRow[];
      return rows.map(toHealth);
    },

    async saveVerification(ownerId, input): Promise<void> {
      db.prepare(
        `INSERT INTO development_preview_verification
         (id, preview_id, owner_id, status, report_json, screenshot_path, screenshot_hash, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        input.id,
        input.previewId,
        ownerId,
        input.status,
        JSON.stringify(input.report),
        input.screenshotPath,
        input.screenshotHash,
        input.createdAt,
      );
    },

    async latestVerification(ownerId, previewId) {
      const row = db
        .prepare(
          `SELECT status, report_json, screenshot_path, screenshot_hash, created_at
           FROM development_preview_verification
           WHERE owner_id = ? AND preview_id = ? ORDER BY created_at DESC LIMIT 1`,
        )
        .get(ownerId, previewId) as VerificationRow | undefined;
      if (!row) return null;
      return {
        status: row.status,
        report: parseJson<PreviewVerificationReport>(
          row.report_json,
          {} as PreviewVerificationReport,
        ),
        screenshotPath: row.screenshot_path,
        screenshotHash: row.screenshot_hash,
        createdAt: row.created_at,
      };
    },
  };
}

let repository: PreviewRepository | null = null;

export function getPreviewRepository(): PreviewRepository {
  repository ??= createSqlitePreviewRepository();
  return repository;
}

export function resetPreviewRepositoryForTests(): void {
  repository = null;
}
