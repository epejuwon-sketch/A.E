/* eslint-disable @typescript-eslint/require-await -- node:sqlite is synchronous; the repository contract stays Promise-based. */
import type { DatabaseSync } from 'node:sqlite';

import { getDatabase } from '@/lib/db';

import type {
  BusinessExecutionRecord,
  BusinessExecutionRepository,
  BusinessExecutionStepRecord,
  CompensationStatus,
  ExecutionAttemptRecord,
  ExecutionEventRecord,
  ExecutionSettingsRecord,
  ExecutionStatus,
  ExecutionStepStatus,
  ExecutionSummary,
  ExecutionVerificationRecord,
  VerificationStatus,
} from './types';

type Row = Record<string, unknown>;
const text = (value: unknown): string | null => (typeof value === 'string' ? value : null);
const requiredText = (value: unknown): string => (typeof value === 'string' ? value : '');
const numberValue = (value: unknown): number =>
  typeof value === 'number' ? value : Number(value ?? 0);
const bool = (value: unknown): boolean => numberValue(value) === 1;
function objectValue(value: unknown): Record<string, unknown> {
  if (typeof value !== 'string') return {};
  try {
    const parsed: unknown = JSON.parse(value);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}
const json = (value: unknown): string => JSON.stringify(value ?? null);
function stringArray(value: unknown): string[] {
  if (typeof value !== 'string') return [];
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed)
      ? parsed.filter((entry): entry is string => typeof entry === 'string')
      : [];
  } catch {
    return [];
  }
}

function execution(row: Row): BusinessExecutionRecord {
  return {
    id: requiredText(row.id),
    ownerId: requiredText(row.owner_id),
    organisationId: requiredText(row.organisation_id),
    objective: requiredText(row.objective),
    summary: requiredText(row.summary),
    sourceType: text(row.source_type) as BusinessExecutionRecord['sourceType'],
    sourceId: text(row.source_id),
    status: requiredText(row.status) as ExecutionStatus,
    risk: requiredText(row.risk) as BusinessExecutionRecord['risk'],
    approvalRequired: bool(row.approval_required),
    approvalPlanId: text(row.approval_plan_id),
    jobId: text(row.job_id),
    conversationId: text(row.conversation_id),
    cancelRequested: bool(row.cancel_requested),
    idempotencyKey: text(row.idempotency_key),
    failureCode: text(row.failure_code),
    failureDetail: text(row.failure_detail),
    createdAt: requiredText(row.created_at),
    updatedAt: requiredText(row.updated_at),
    startedAt: text(row.started_at),
    completedAt: text(row.completed_at),
    cancelledAt: text(row.cancelled_at),
  };
}
function summary(row: Row): ExecutionSummary {
  return {
    ...execution(row),
    stepCount: numberValue(row.step_count),
    completedStepCount: numberValue(row.completed_step_count),
    verifiedStepCount: numberValue(row.verified_step_count),
    failedStepCount: numberValue(row.failed_step_count),
  };
}
function step(row: Row): BusinessExecutionStepRecord {
  return {
    id: requiredText(row.id),
    ownerId: requiredText(row.owner_id),
    executionId: requiredText(row.execution_id),
    sequence: numberValue(row.sequence),
    capabilityId: requiredText(row.capability_id),
    title: requiredText(row.title),
    description: requiredText(row.description),
    input: objectValue(row.input_json),
    status: requiredText(row.status) as ExecutionStepStatus,
    risk: requiredText(row.risk) as BusinessExecutionStepRecord['risk'],
    approvalRequired: bool(row.approval_required),
    changesExternalState: bool(row.external_state),
    retrySafe: bool(row.retry_safe),
    attemptCount: numberValue(row.attempt_count),
    maxAttempts: numberValue(row.max_attempts),
    idempotencyKey: requiredText(row.idempotency_key),
    approvalTaskId: text(row.approval_task_id),
    approvalId: text(row.approval_id),
    startedAt: text(row.started_at),
    completedAt: text(row.completed_at),
    failedAt: text(row.failed_at),
    result: row.result_json === null ? null : objectValue(row.result_json),
    errorCode: text(row.error_code),
    errorDetail: text(row.error_detail),
    verificationStatus: requiredText(row.verification_status) as VerificationStatus,
    compensationStatus: requiredText(row.compensation_status) as CompensationStatus,
    createdAt: requiredText(row.created_at),
    updatedAt: requiredText(row.updated_at),
  };
}
function verification(row: Row): ExecutionVerificationRecord {
  return {
    id: requiredText(row.id),
    ownerId: requiredText(row.owner_id),
    executionId: requiredText(row.execution_id),
    stepId: requiredText(row.step_id),
    status: requiredText(row.status) as VerificationStatus,
    method: requiredText(row.method),
    expected: objectValue(row.expected_json),
    observed: objectValue(row.observed_json),
    sourceService: requiredText(row.source_service),
    evidenceRef: text(row.evidence_ref),
    detail: requiredText(row.detail),
    checkedAt: requiredText(row.checked_at),
  };
}
function attempt(row: Row): ExecutionAttemptRecord {
  return {
    id: requiredText(row.id),
    ownerId: requiredText(row.owner_id),
    executionId: requiredText(row.execution_id),
    stepId: requiredText(row.step_id),
    attemptNumber: numberValue(row.attempt_number),
    status: requiredText(row.status) as ExecutionAttemptRecord['status'],
    startedAt: requiredText(row.started_at),
    finishedAt: text(row.finished_at),
    workerId: text(row.worker_id),
    jobId: text(row.job_id),
    result: row.result_json === null ? null : objectValue(row.result_json),
    errorCode: text(row.error_code),
    errorDetail: text(row.error_detail),
    idempotencyKey: requiredText(row.idempotency_key),
  };
}
function event(row: Row): ExecutionEventRecord {
  return {
    id: requiredText(row.id),
    ownerId: requiredText(row.owner_id),
    executionId: requiredText(row.execution_id),
    eventType: requiredText(row.event_type),
    detail: objectValue(row.detail_json),
    createdAt: requiredText(row.created_at),
  };
}

export interface BusinessExecutionRepositoryOptions {
  db?: DatabaseSync;
  now?: () => string;
}

export function createBusinessExecutionRepository(
  options: BusinessExecutionRepositoryOptions = {},
): BusinessExecutionRepository {
  const db = options.db ?? getDatabase();
  const now = options.now ?? (() => new Date().toISOString());
  const one = (sql: string, params: unknown[]): Row | null =>
    (db.prepare(sql).get(...(params as never[])) as Row | undefined) ?? null;
  const all = (sql: string, params: unknown[]): Row[] =>
    db.prepare(sql).all(...(params as never[]));
  function updateRow(
    table: string,
    ownerId: string,
    id: string,
    patch: Record<string, unknown>,
    mapping: Record<string, string>,
  ): boolean {
    const sets: string[] = [];
    const values: unknown[] = [];
    for (const [key, column] of Object.entries(mapping)) {
      if (patch[key] === undefined) continue;
      sets.push(`${column} = ?`);
      values.push(typeof patch[key] === 'boolean' ? Number(patch[key]) : patch[key]);
    }
    if (sets.length === 0) return false;
    sets.push('updated_at = ?');
    values.push(now(), ownerId, id);
    db.prepare(`UPDATE ${table} SET ${sets.join(', ')} WHERE owner_id = ? AND id = ?`).run(
      ...(values as never[]),
    );
    return true;
  }

  const repository: BusinessExecutionRepository = {
    async describe(ownerId) {
      try {
        one('SELECT COUNT(*) AS count FROM business_executions WHERE owner_id = ?', [ownerId]);
        return { state: 'ready', detail: 'Business execution storage is available.' };
      } catch {
        return { state: 'error', detail: 'Business execution storage could not be read.' };
      }
    },
    async list(ownerId, filters = {}) {
      const where = ['e.owner_id = ?'];
      const params: unknown[] = [ownerId];
      if (filters.organisationId) {
        where.push('e.organisation_id = ?');
        params.push(filters.organisationId);
      }
      if (filters.status) {
        where.push('e.status = ?');
        params.push(filters.status);
      }
      params.push(Math.max(1, Math.min(100, filters.limit ?? 30)));
      return all(
        `SELECT e.*,
           (SELECT COUNT(*) FROM business_execution_steps s WHERE s.owner_id = e.owner_id AND s.execution_id = e.id) AS step_count,
           (SELECT COUNT(*) FROM business_execution_steps s WHERE s.owner_id = e.owner_id AND s.execution_id = e.id AND s.status = 'completed') AS completed_step_count,
           (SELECT COUNT(*) FROM business_execution_steps s WHERE s.owner_id = e.owner_id AND s.execution_id = e.id AND s.verification_status = 'verified') AS verified_step_count,
           (SELECT COUNT(*) FROM business_execution_steps s WHERE s.owner_id = e.owner_id AND s.execution_id = e.id AND s.status = 'failed') AS failed_step_count
         FROM business_executions e WHERE ${where.join(' AND ')} ORDER BY e.created_at DESC LIMIT ?`,
        params,
      ).map(summary);
    },
    async get(ownerId, id) {
      const row = one('SELECT * FROM business_executions WHERE owner_id = ? AND id = ?', [
        ownerId,
        id,
      ]);
      if (!row) return null;
      const record = execution(row);
      return {
        execution: record,
        steps: all(
          'SELECT * FROM business_execution_steps WHERE owner_id = ? AND execution_id = ? ORDER BY sequence ASC',
          [ownerId, id],
        ).map(step),
        verifications: all(
          'SELECT * FROM business_execution_verifications WHERE owner_id = ? AND execution_id = ? ORDER BY checked_at ASC',
          [ownerId, id],
        ).map(verification),
        attempts: all(
          'SELECT * FROM business_execution_attempts WHERE owner_id = ? AND execution_id = ? ORDER BY started_at ASC',
          [ownerId, id],
        ).map(attempt),
        events: all(
          'SELECT * FROM business_execution_events WHERE owner_id = ? AND execution_id = ? ORDER BY created_at ASC',
          [ownerId, id],
        ).map(event),
        settings: await repository.getSettings(ownerId, record.organisationId),
      };
    },
    async getByApprovalPlan(ownerId, planId) {
      const row = one(
        'SELECT * FROM business_executions WHERE owner_id = ? AND approval_plan_id = ?',
        [ownerId, planId],
      );
      return row ? execution(row) : null;
    },
    async create(ownerId, record, steps) {
      db.exec('BEGIN IMMEDIATE');
      try {
        db.prepare(
          `INSERT INTO business_executions (id, owner_id, organisation_id, objective, summary, source_type, source_id, status, risk, approval_required, approval_plan_id, job_id, conversation_id, cancel_requested, idempotency_key, failure_code, failure_detail, created_at, updated_at, started_at, completed_at, cancelled_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run(
          record.id,
          ownerId,
          record.organisationId,
          record.objective,
          record.summary,
          record.sourceType,
          record.sourceId,
          record.status,
          record.risk,
          Number(record.approvalRequired),
          record.approvalPlanId,
          record.jobId,
          record.conversationId,
          Number(record.cancelRequested),
          record.idempotencyKey,
          record.failureCode,
          record.failureDetail,
          record.createdAt,
          record.updatedAt,
          record.startedAt,
          record.completedAt,
          record.cancelledAt,
        );
        for (const entry of steps) {
          db.prepare(
            `INSERT INTO business_execution_steps (id, owner_id, execution_id, sequence, capability_id, title, description, input_json, status, risk, approval_required, external_state, retry_safe, attempt_count, max_attempts, idempotency_key, approval_task_id, approval_id, started_at, completed_at, failed_at, result_json, error_code, error_detail, verification_status, compensation_status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          ).run(
            entry.id,
            ownerId,
            entry.executionId,
            entry.sequence,
            entry.capabilityId,
            entry.title,
            entry.description,
            json(entry.input),
            entry.status,
            entry.risk,
            Number(entry.approvalRequired),
            Number(entry.changesExternalState),
            Number(entry.retrySafe),
            entry.attemptCount,
            entry.maxAttempts,
            entry.idempotencyKey,
            entry.approvalTaskId,
            entry.approvalId,
            entry.startedAt,
            entry.completedAt,
            entry.failedAt,
            entry.result === null ? null : json(entry.result),
            entry.errorCode,
            entry.errorDetail,
            entry.verificationStatus,
            entry.compensationStatus,
            entry.createdAt,
            entry.updatedAt,
          );
        }
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
      return (await repository.get(ownerId, record.id))!;
    },
    async updateExecution(ownerId, id, patch) {
      updateRow('business_executions', ownerId, id, patch, {
        objective: 'objective',
        summary: 'summary',
        status: 'status',
        risk: 'risk',
        approvalRequired: 'approval_required',
        approvalPlanId: 'approval_plan_id',
        jobId: 'job_id',
        cancelRequested: 'cancel_requested',
        failureCode: 'failure_code',
        failureDetail: 'failure_detail',
        startedAt: 'started_at',
        completedAt: 'completed_at',
        cancelledAt: 'cancelled_at',
      });
      const row = one('SELECT * FROM business_executions WHERE owner_id = ? AND id = ?', [
        ownerId,
        id,
      ]);
      return row ? execution(row) : null;
    },
    async updateStep(ownerId, stepId, patch) {
      updateRow(
        'business_execution_steps',
        ownerId,
        stepId,
        {
          ...patch,
          ...(patch.result !== undefined
            ? { result: patch.result === null ? null : json(patch.result) }
            : {}),
        },
        {
          status: 'status',
          attemptCount: 'attempt_count',
          maxAttempts: 'max_attempts',
          approvalTaskId: 'approval_task_id',
          approvalId: 'approval_id',
          startedAt: 'started_at',
          completedAt: 'completed_at',
          failedAt: 'failed_at',
          result: 'result_json',
          errorCode: 'error_code',
          errorDetail: 'error_detail',
          verificationStatus: 'verification_status',
          compensationStatus: 'compensation_status',
        },
      );
      const row = one('SELECT * FROM business_execution_steps WHERE owner_id = ? AND id = ?', [
        ownerId,
        stepId,
      ]);
      return row ? step(row) : null;
    },
    async createVerification(ownerId, record) {
      db.prepare(
        `INSERT INTO business_execution_verifications (id, owner_id, execution_id, step_id, status, method, expected_json, observed_json, source_service, evidence_ref, detail, checked_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        record.id,
        ownerId,
        record.executionId,
        record.stepId,
        record.status,
        record.method,
        json(record.expected),
        json(record.observed),
        record.sourceService,
        record.evidenceRef,
        record.detail,
        record.checkedAt,
      );
      return record;
    },
    async createAttempt(ownerId, record) {
      db.prepare(
        `INSERT INTO business_execution_attempts (id, owner_id, execution_id, step_id, attempt_number, status, started_at, finished_at, worker_id, job_id, result_json, error_code, error_detail, idempotency_key) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        record.id,
        ownerId,
        record.executionId,
        record.stepId,
        record.attemptNumber,
        record.status,
        record.startedAt,
        record.finishedAt,
        record.workerId,
        record.jobId,
        record.result === null ? null : json(record.result),
        record.errorCode,
        record.errorDetail,
        record.idempotencyKey,
      );
      return record;
    },
    async updateAttempt(ownerId, attemptId, patch) {
      updateRow(
        'business_execution_attempts',
        ownerId,
        attemptId,
        {
          ...patch,
          ...(patch.result !== undefined
            ? { result: patch.result === null ? null : json(patch.result) }
            : {}),
        },
        {
          status: 'status',
          finishedAt: 'finished_at',
          result: 'result_json',
          errorCode: 'error_code',
          errorDetail: 'error_detail',
        },
      );
      const row = one('SELECT * FROM business_execution_attempts WHERE owner_id = ? AND id = ?', [
        ownerId,
        attemptId,
      ]);
      return row ? attempt(row) : null;
    },
    async appendEvent(ownerId, record) {
      db.prepare(
        `INSERT INTO business_execution_events (id, owner_id, execution_id, event_type, detail_json, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
      ).run(
        record.id,
        ownerId,
        record.executionId,
        record.eventType,
        json(record.detail),
        record.createdAt,
      );
      return record;
    },
    async getSettings(ownerId, organisationId) {
      const row = one(
        'SELECT * FROM business_execution_settings WHERE owner_id = ? AND organisation_id = ?',
        [ownerId, organisationId],
      );
      if (!row)
        return {
          ownerId,
          organisationId,
          enabledCapabilities: [],
          updatedAt: now(),
        } satisfies ExecutionSettingsRecord;
      return {
        ownerId,
        organisationId,
        enabledCapabilities: stringArray(row.enabled_capabilities_json),
        updatedAt: requiredText(row.updated_at),
      };
    },
    async updateSettings(ownerId, organisationId, enabledCapabilities) {
      const unique = [...new Set(enabledCapabilities)].sort();
      db.prepare(
        `INSERT INTO business_execution_settings (owner_id, organisation_id, enabled_capabilities_json, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT (owner_id, organisation_id) DO UPDATE SET enabled_capabilities_json = excluded.enabled_capabilities_json, updated_at = excluded.updated_at`,
      ).run(ownerId, organisationId, json(unique), now());
      return repository.getSettings(ownerId, organisationId);
    },
  };
  return repository;
}

let defaultRepository: BusinessExecutionRepository | null = null;
export function getBusinessExecutionRepository(): BusinessExecutionRepository {
  defaultRepository ??= createBusinessExecutionRepository();
  return defaultRepository;
}
export function resetBusinessExecutionRepositoryForTests(): void {
  defaultRepository = null;
}

export type { BusinessExecutionRepository } from './types';
