/* eslint-disable @typescript-eslint/require-await -- node:sqlite is synchronous; the contract stays Promise-based. */
import type { DatabaseSync } from 'node:sqlite';

import { getDatabase } from '@/lib/db';
import { ValidationError } from '@/lib/platform/errors';

import type {
  AppendPlanEventInput,
  CreateApprovalRecordInput,
  CreatePlanRecordInput,
  ListPlansOptions,
  PlanApproval,
  PlanDetail,
  PlanEvent,
  PlanListResult,
  PlanRecord,
  PlanRepository,
  PlanStatus,
  PlanSummary,
  PlanTask,
  PlanningStorageStatus,
  RequestUnderstanding,
  TaskStatus,
  UpdateApprovalRecordInput,
  UpdateTaskRecordInput,
} from './types';

interface PlanRow {
  id: string;
  owner_id: string;
  conversation_id: string | null;
  source_message_id: string | null;
  original_request: string;
  intended_outcome: string;
  summary: string;
  understanding_json: string;
  context_json: string;
  status: PlanStatus;
  risk: PlanRecord['risk'];
  requires_approval: number;
  provider: string | null;
  model: string | null;
  planner_version: string;
  execution_support: 'none' | 'adapter';
  correlation_id: string;
  idempotency_key: string | null;
  approved_at: string | null;
  cancelled_at: string | null;
  completed_at: string | null;
  expires_at: string | null;
  last_error_code: string | null;
  created_at: string;
  updated_at: string;
  task_count?: number;
  completed_task_count?: number;
  blocked_task_count?: number;
  pending_approval_count?: number;
}

interface TaskRow {
  id: string;
  plan_id: string;
  owner_id: string;
  sequence: number;
  task_key: string;
  title: string;
  description: string;
  kind: PlanTask['kind'];
  status: TaskStatus;
  capabilities_json: string;
  inputs_json: string;
  expected_outputs_json: string;
  preconditions_json: string;
  risk: PlanTask['risk'];
  approval_required: number;
  optional: number;
  conditional_note: string | null;
  estimated_complexity: PlanTask['estimatedComplexity'];
  attempt_count: number;
  max_attempts: number;
  started_at: string | null;
  completed_at: string | null;
  failed_at: string | null;
  blocker_code: string | null;
  blocker_detail: string | null;
  failure_code: string | null;
  failure_detail: string | null;
  result_json: string | null;
  idempotency_key: string | null;
  created_at: string;
  updated_at: string;
}

interface ApprovalRow {
  id: string;
  owner_id: string;
  plan_id: string;
  task_id: string | null;
  scope: PlanApproval['scope'];
  action: string;
  payload_hash: string;
  status: PlanApproval['status'];
  requested_at: string;
  decided_at: string | null;
  expires_at: string | null;
  consumed_at: string | null;
  reason: string | null;
}

interface EventRow {
  id: string;
  owner_id: string;
  plan_id: string;
  task_id: string | null;
  topic: string;
  payload_json: string;
  correlation_id: string;
  created_at: string;
}

function parseJson<T>(value: string, fallback: T): T {
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

function toPlanRecord(row: PlanRow): PlanRecord {
  return {
    id: row.id,
    ownerId: row.owner_id,
    conversationId: row.conversation_id,
    sourceMessageId: row.source_message_id,
    originalRequest: row.original_request,
    intendedOutcome: row.intended_outcome,
    summary: row.summary,
    status: row.status,
    risk: row.risk,
    requiresApproval: row.requires_approval === 1,
    provider: row.provider,
    model: row.model,
    plannerVersion: row.planner_version,
    executionSupport: row.execution_support,
    correlationId: row.correlation_id,
    idempotencyKey: row.idempotency_key,
    approvedAt: row.approved_at,
    cancelledAt: row.cancelled_at,
    completedAt: row.completed_at,
    expiresAt: row.expires_at,
    lastErrorCode: row.last_error_code,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toPlanSummary(row: PlanRow): PlanSummary {
  return {
    ...toPlanRecord(row),
    taskCount: Number(row.task_count ?? 0),
    completedTaskCount: Number(row.completed_task_count ?? 0),
    blockedTaskCount: Number(row.blocked_task_count ?? 0),
    pendingApprovalCount: Number(row.pending_approval_count ?? 0),
  };
}

function toTask(row: TaskRow, dependencies: string[]): PlanTask {
  return {
    id: row.id,
    planId: row.plan_id,
    ownerId: row.owner_id,
    sequence: Number(row.sequence),
    key: row.task_key,
    title: row.title,
    description: row.description,
    kind: row.kind,
    status: row.status,
    capabilities: parseJson<string[]>(row.capabilities_json, []),
    inputs: parseJson<string[]>(row.inputs_json, []),
    expectedOutputs: parseJson<string[]>(row.expected_outputs_json, []),
    preconditions: parseJson<string[]>(row.preconditions_json, []),
    dependencies,
    risk: row.risk,
    approvalRequired: row.approval_required === 1,
    optional: row.optional === 1,
    conditional: row.conditional_note,
    estimatedComplexity: row.estimated_complexity,
    attemptCount: Number(row.attempt_count),
    maxAttempts: Number(row.max_attempts),
    startedAt: row.started_at,
    completedAt: row.completed_at,
    failedAt: row.failed_at,
    blockerCode: row.blocker_code,
    blockerDetail: row.blocker_detail,
    failureCode: row.failure_code,
    failureDetail: row.failure_detail,
    result: row.result_json === null ? null : parseJson<unknown>(row.result_json, null),
    idempotencyKey: row.idempotency_key,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toApproval(row: ApprovalRow): PlanApproval {
  return {
    id: row.id,
    ownerId: row.owner_id,
    planId: row.plan_id,
    taskId: row.task_id,
    scope: row.scope,
    action: row.action,
    payloadHash: row.payload_hash,
    status: row.status,
    requestedAt: row.requested_at,
    decidedAt: row.decided_at,
    expiresAt: row.expires_at,
    consumedAt: row.consumed_at,
    reason: row.reason,
  };
}

function toEvent(row: EventRow): PlanEvent {
  return {
    id: row.id,
    ownerId: row.owner_id,
    planId: row.plan_id,
    taskId: row.task_id,
    topic: row.topic,
    payload: parseJson<Record<string, unknown>>(row.payload_json, {}),
    correlationId: row.correlation_id,
    createdAt: row.created_at,
  };
}

function requireId(value: string, label: string): void {
  if (!value || value.length > 128) throw new ValidationError(`${label} is not valid.`);
}

const SUMMARY_SELECT = `
  SELECT
    p.*,
    (SELECT COUNT(*) FROM task_steps s WHERE s.plan_id = p.id) AS task_count,
    (SELECT COUNT(*) FROM task_steps s WHERE s.plan_id = p.id AND s.status = 'completed') AS completed_task_count,
    (SELECT COUNT(*) FROM task_steps s WHERE s.plan_id = p.id AND s.status = 'blocked') AS blocked_task_count,
    (SELECT COUNT(*) FROM task_approvals a WHERE a.plan_id = p.id AND a.status = 'pending') AS pending_approval_count
  FROM task_plans p
  WHERE p.owner_id = ?
`;

export interface SqlitePlanRepositoryOptions {
  db?: DatabaseSync;
  now?: () => string;
  generateId?: () => string;
}

export function createSqlitePlanRepository(
  options: SqlitePlanRepositoryOptions = {},
): PlanRepository {
  const db = options.db ?? getDatabase();
  const now = options.now ?? (() => new Date().toISOString());
  const generateId = options.generateId ?? (() => crypto.randomUUID());

  function getTaskRow(ownerId: string, planId: string, taskId: string): TaskRow | null {
    return (
      (db
        .prepare('SELECT * FROM task_steps WHERE owner_id = ? AND plan_id = ? AND id = ?')
        .get(ownerId, planId, taskId) as TaskRow | undefined) ?? null
    );
  }

  function dependenciesFor(ownerId: string, planId: string): Map<string, string[]> {
    const rows = db
      .prepare(
        'SELECT task_id, depends_on_task_id FROM task_dependencies WHERE owner_id = ? AND plan_id = ?',
      )
      .all(ownerId, planId) as Array<{ task_id: string; depends_on_task_id: string }>;
    const map = new Map<string, string[]>();
    for (const row of rows) {
      const current = map.get(row.task_id) ?? [];
      current.push(row.depends_on_task_id);
      map.set(row.task_id, current);
    }
    return map;
  }

  function get(ownerId: string, planId: string): PlanDetail | null {
    requireId(planId, 'Plan id');
    const row = db.prepare(`${SUMMARY_SELECT} AND p.id = ?`).get(ownerId, planId) as
      PlanRow | undefined;
    if (!row) return null;

    const dependencies = dependenciesFor(ownerId, planId);
    const tasks = (
      db
        .prepare(
          'SELECT * FROM task_steps WHERE owner_id = ? AND plan_id = ? ORDER BY sequence ASC',
        )
        .all(ownerId, planId) as unknown as TaskRow[]
    ).map((task) => toTask(task, dependencies.get(task.id) ?? []));
    const approvals = (
      db
        .prepare(
          'SELECT * FROM task_approvals WHERE owner_id = ? AND plan_id = ? ORDER BY requested_at ASC',
        )
        .all(ownerId, planId) as unknown as ApprovalRow[]
    ).map(toApproval);
    const events = (
      db
        .prepare(
          'SELECT * FROM task_events WHERE owner_id = ? AND plan_id = ? ORDER BY created_at ASC',
        )
        .all(ownerId, planId) as unknown as EventRow[]
    ).map(toEvent);

    return {
      ...toPlanSummary(row),
      understanding: parseJson<RequestUnderstanding>(row.understanding_json, {
        kind: 'question',
        confidence: 0,
        intendedOutcome: row.intended_outcome,
        requiresPlan: true,
        requirements: [],
        constraints: [],
        expectedDeliverables: [],
        suggestedCapabilities: [],
        missingInformation: [],
        clarificationQuestion: null,
        risks: [],
        externalDependencies: [],
        approvalRequirements: [],
        risk: row.risk,
        rationale: '',
      }),
      context: parseJson(row.context_json, {
        conversationId: row.conversation_id,
        conversationMessageCount: 0,
        memoryCount: 0,
        documentCount: 0,
        conflictCount: 0,
        sources: [],
        boundedChars: 0,
      }),
      tasks,
      approvals,
      events,
    };
  }

  return {
    async describe(): Promise<PlanningStorageStatus> {
      try {
        const plans = db.prepare('SELECT COUNT(*) AS count FROM task_plans').get() as {
          count: number;
        };
        const tasks = db.prepare('SELECT COUNT(*) AS count FROM task_steps').get() as {
          count: number;
        };
        return {
          state: 'ready',
          detail: 'Plans, tasks and approvals are stored durably in SQLite.',
          planCount: Number(plans.count),
          taskCount: Number(tasks.count),
        };
      } catch {
        return {
          state: 'error',
          detail: 'Planning storage could not be read.',
          planCount: 0,
          taskCount: 0,
        };
      }
    },

    async create(ownerId: string, input: CreatePlanRecordInput): Promise<PlanDetail> {
      requireId(input.id, 'Plan id');
      const timestamp = now();
      db.exec('BEGIN IMMEDIATE');
      try {
        db.prepare(
          `INSERT INTO task_plans (
             id, owner_id, conversation_id, source_message_id, original_request,
             intended_outcome, summary, understanding_json, context_json, status, risk,
             requires_approval, provider, model, planner_version, execution_support,
             correlation_id, idempotency_key, approved_at, cancelled_at, completed_at,
             expires_at, last_error_code, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, NULL, NULL, NULL, ?, ?)`,
        ).run(
          input.id,
          ownerId,
          input.conversationId,
          input.sourceMessageId,
          input.originalRequest,
          input.intendedOutcome,
          input.summary,
          JSON.stringify(input.understanding),
          JSON.stringify(input.context),
          input.status,
          input.risk,
          input.requiresApproval ? 1 : 0,
          input.provider,
          input.model,
          input.plannerVersion,
          input.executionSupport,
          input.correlationId,
          input.idempotencyKey,
          timestamp,
          timestamp,
        );

        const insertTask = db.prepare(
          `INSERT INTO task_steps (
             id, plan_id, owner_id, sequence, task_key, title, description, kind, status,
             capabilities_json, inputs_json, expected_outputs_json, preconditions_json,
             risk, approval_required, optional, conditional_note, estimated_complexity,
             attempt_count, max_attempts, started_at, completed_at, failed_at, blocker_code,
             blocker_detail, failure_code, failure_detail, result_json, idempotency_key,
             created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 1, NULL, NULL, NULL, ?, ?, NULL, NULL, NULL, NULL, ?, ?)`,
        );
        for (const task of input.tasks) {
          insertTask.run(
            task.id,
            input.id,
            ownerId,
            task.sequence,
            task.key,
            task.title,
            task.description,
            task.kind,
            task.status,
            JSON.stringify(task.capabilities),
            JSON.stringify(task.inputs),
            JSON.stringify(task.expectedOutputs),
            JSON.stringify(task.preconditions),
            task.risk,
            task.approvalRequired ? 1 : 0,
            task.optional ? 1 : 0,
            task.conditional,
            task.estimatedComplexity,
            task.blockerCode ?? null,
            task.blockerDetail ?? null,
            timestamp,
            timestamp,
          );
        }

        const insertDependency = db.prepare(
          'INSERT INTO task_dependencies (plan_id, owner_id, task_id, depends_on_task_id) VALUES (?, ?, ?, ?)',
        );
        for (const task of input.tasks) {
          for (const dependency of task.dependsOnTaskIds) {
            insertDependency.run(input.id, ownerId, task.id, dependency);
          }
        }

        const insertApproval = db.prepare(
          `INSERT INTO task_approvals (
             id, owner_id, plan_id, task_id, scope, action, payload_hash, status,
             requested_at, decided_at, expires_at, consumed_at, reason
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, NULL, NULL)`,
        );
        for (const approval of input.approvals) {
          insertApproval.run(
            approval.id,
            ownerId,
            input.id,
            approval.taskId,
            approval.scope,
            approval.action,
            approval.payloadHash,
            approval.status,
            approval.requestedAt,
            approval.expiresAt,
          );
        }

        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }

      const created = get(ownerId, input.id);
      if (!created) throw new Error('The plan could not be read back after creation.');
      return created;
    },

    async get(ownerId: string, planId: string): Promise<PlanDetail | null> {
      return get(ownerId, planId);
    },

    async list(ownerId: string, listOptions: ListPlansOptions = {}): Promise<PlanListResult> {
      const limit = Math.min(50, Math.max(1, Math.trunc(listOptions.limit ?? 20)));
      const conditions: string[] = [];
      const parameters: Array<string | number> = [ownerId];
      if (listOptions.conversationId) {
        conditions.push('p.conversation_id = ?');
        parameters.push(listOptions.conversationId);
      }
      if (listOptions.status) {
        conditions.push('p.status = ?');
        parameters.push(listOptions.status);
      }
      const where = conditions.length > 0 ? ` AND ${conditions.join(' AND ')}` : '';
      const rows = db
        .prepare(`${SUMMARY_SELECT}${where} ORDER BY p.updated_at DESC, p.id DESC LIMIT ?`)
        .all(...parameters, limit) as unknown as PlanRow[];
      const totalRow = db
        .prepare(`SELECT COUNT(*) AS count FROM task_plans p WHERE p.owner_id = ?${where}`)
        .get(...parameters) as { count: number };
      return {
        items: rows.map(toPlanSummary),
        total: Number(totalRow.count),
      };
    },

    async findByIdempotency(ownerId: string, idempotencyKey: string): Promise<PlanDetail | null> {
      const row = db
        .prepare('SELECT id FROM task_plans WHERE owner_id = ? AND idempotency_key = ?')
        .get(ownerId, idempotencyKey) as { id: string } | undefined;
      return row ? get(ownerId, row.id) : null;
    },

    async updatePlanStatus(
      ownerId: string,
      planId: string,
      status: PlanStatus,
      patch: {
        approvedAt?: string | null;
        cancelledAt?: string | null;
        completedAt?: string | null;
        lastErrorCode?: string | null;
      } = {},
    ): Promise<PlanRecord | null> {
      const timestamp = now();
      const fields = ['status = ?', 'updated_at = ?'];
      const values: Array<string | null> = [status, timestamp];
      if (patch.approvedAt !== undefined) {
        fields.push('approved_at = ?');
        values.push(patch.approvedAt);
      }
      if (patch.cancelledAt !== undefined) {
        fields.push('cancelled_at = ?');
        values.push(patch.cancelledAt);
      }
      if (patch.completedAt !== undefined) {
        fields.push('completed_at = ?');
        values.push(patch.completedAt);
      }
      if (patch.lastErrorCode !== undefined) {
        fields.push('last_error_code = ?');
        values.push(patch.lastErrorCode);
      }
      values.push(ownerId, planId);
      const result = db
        .prepare(`UPDATE task_plans SET ${fields.join(', ')} WHERE owner_id = ? AND id = ?`)
        .run(...values);
      if (Number(result.changes) === 0) return null;
      const row = db
        .prepare('SELECT * FROM task_plans WHERE owner_id = ? AND id = ?')
        .get(ownerId, planId) as PlanRow | undefined;
      return row ? toPlanRecord(row) : null;
    },

    async updateTask(
      ownerId: string,
      planId: string,
      taskId: string,
      input: UpdateTaskRecordInput,
    ): Promise<PlanTask | null> {
      const current = getTaskRow(ownerId, planId, taskId);
      if (!current) return null;
      const fields: string[] = [];
      const values: Array<string | number | null> = [];
      const add = (field: string, value: string | number | null) => {
        fields.push(`${field} = ?`);
        values.push(value);
      };
      if (input.description !== undefined) add('description', input.description);
      if (input.optional !== undefined) add('optional', input.optional ? 1 : 0);
      if (input.status !== undefined) add('status', input.status);
      if (input.blockerCode !== undefined) add('blocker_code', input.blockerCode);
      if (input.blockerDetail !== undefined) add('blocker_detail', input.blockerDetail);
      if (input.failureCode !== undefined) add('failure_code', input.failureCode);
      if (input.failureDetail !== undefined) add('failure_detail', input.failureDetail);
      if (input.result !== undefined) add('result_json', JSON.stringify(input.result));
      if (input.idempotencyKey !== undefined) add('idempotency_key', input.idempotencyKey);
      if (input.startedAt !== undefined) add('started_at', input.startedAt);
      if (input.completedAt !== undefined) add('completed_at', input.completedAt);
      if (input.failedAt !== undefined) add('failed_at', input.failedAt);
      if (input.attemptCount !== undefined) add('attempt_count', input.attemptCount);
      if (input.maxAttempts !== undefined) add('max_attempts', input.maxAttempts);
      if (fields.length === 0) return toTask(current, []);

      add('updated_at', now());
      values.push(ownerId, planId, taskId);
      db.prepare(
        `UPDATE task_steps SET ${fields.join(', ')} WHERE owner_id = ? AND plan_id = ? AND id = ?`,
      ).run(...values);
      const updated = getTaskRow(ownerId, planId, taskId);
      if (!updated) return null;
      const dependencies = dependenciesFor(ownerId, planId).get(taskId) ?? [];
      return toTask(updated, dependencies);
    },

    async createApproval(
      ownerId: string,
      planId: string,
      input: CreateApprovalRecordInput,
    ): Promise<PlanApproval> {
      db.prepare(
        `INSERT INTO task_approvals (
           id, owner_id, plan_id, task_id, scope, action, payload_hash, status,
           requested_at, decided_at, expires_at, consumed_at, reason
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, NULL, NULL)`,
      ).run(
        input.id,
        ownerId,
        planId,
        input.taskId,
        input.scope,
        input.action,
        input.payloadHash,
        input.status,
        input.requestedAt,
        input.expiresAt,
      );
      const approval = await this.getApproval(ownerId, planId, input.id);
      if (!approval) throw new Error('The approval could not be read back.');
      return approval;
    },

    async getApproval(
      ownerId: string,
      planId: string,
      approvalId: string,
    ): Promise<PlanApproval | null> {
      const row = db
        .prepare('SELECT * FROM task_approvals WHERE owner_id = ? AND plan_id = ? AND id = ?')
        .get(ownerId, planId, approvalId) as ApprovalRow | undefined;
      return row ? toApproval(row) : null;
    },

    async updateApproval(
      ownerId: string,
      planId: string,
      approvalId: string,
      input: UpdateApprovalRecordInput,
    ): Promise<PlanApproval | null> {
      const fields: string[] = [];
      const values: Array<string | null> = [];
      const add = (field: string, value: string | null) => {
        fields.push(`${field} = ?`);
        values.push(value);
      };
      if (input.status !== undefined) add('status', input.status);
      if (input.decidedAt !== undefined) add('decided_at', input.decidedAt);
      if (input.consumedAt !== undefined) add('consumed_at', input.consumedAt);
      if (input.reason !== undefined) add('reason', input.reason);
      if (fields.length === 0) return this.getApproval(ownerId, planId, approvalId);
      values.push(ownerId, planId, approvalId);
      db.prepare(
        `UPDATE task_approvals SET ${fields.join(', ')} WHERE owner_id = ? AND plan_id = ? AND id = ?`,
      ).run(...values);
      return this.getApproval(ownerId, planId, approvalId);
    },

    async appendEvent(ownerId: string, input: AppendPlanEventInput): Promise<PlanEvent> {
      const event: EventRow = {
        id: generateId(),
        owner_id: ownerId,
        plan_id: input.planId,
        task_id: input.taskId ?? null,
        topic: input.topic,
        payload_json: JSON.stringify(input.payload ?? {}),
        correlation_id: input.correlationId,
        created_at: now(),
      };
      db.prepare(
        `INSERT INTO task_events (id, owner_id, plan_id, task_id, topic, payload_json, correlation_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        event.id,
        event.owner_id,
        event.plan_id,
        event.task_id,
        event.topic,
        event.payload_json,
        event.correlation_id,
        event.created_at,
      );
      return toEvent(event);
    },

    async reconcileInterrupted(ownerId: string, olderThan: string): Promise<number> {
      const rows = db
        .prepare(
          `SELECT * FROM task_steps
           WHERE owner_id = ? AND status = 'running' AND started_at IS NOT NULL AND started_at <= ?`,
        )
        .all(ownerId, olderThan) as unknown as TaskRow[];
      if (rows.length === 0) return 0;
      const timestamp = now();
      db.exec('BEGIN IMMEDIATE');
      try {
        for (const row of rows) {
          db.prepare(
            `UPDATE task_steps SET status = 'blocked', blocker_code = 'interrupted',
               blocker_detail = 'The application restarted before this task reported a result.',
               updated_at = ? WHERE owner_id = ? AND id = ?`,
          ).run(timestamp, ownerId, row.id);
          db.prepare(
            `UPDATE task_plans SET status = 'blocked', last_error_code = 'task_interrupted', updated_at = ?
             WHERE owner_id = ? AND id = ? AND status = 'running'`,
          ).run(timestamp, ownerId, row.plan_id);
          db.prepare(
            `INSERT INTO task_events (id, owner_id, plan_id, task_id, topic, payload_json, correlation_id, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          ).run(
            generateId(),
            ownerId,
            row.plan_id,
            row.id,
            'task.recovery_required',
            JSON.stringify({ code: 'interrupted' }),
            `recovery-${row.id}`,
            timestamp,
          );
        }
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
      return rows.length;
    },
  };
}

let repository: PlanRepository | null = null;

export function getPlanRepository(): PlanRepository {
  repository ??= createSqlitePlanRepository();
  return repository;
}

export function resetPlanRepositoryForTests(): void {
  repository = null;
}
