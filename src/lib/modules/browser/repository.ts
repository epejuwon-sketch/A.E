/* eslint-disable @typescript-eslint/require-await -- node:sqlite is synchronous; the contract stays Promise-based. */
import type { DatabaseSync } from 'node:sqlite';

import { getDatabase } from '@/lib/db';

import type {
  BrowserApprovalRecord,
  BrowserApprovalStatus,
  BrowserExecutionPolicy,
  BrowserResourceLimits,
  BrowserRunStatus,
  BrowserSessionRecord,
  BrowserSessionStatus,
  BrowserStep,
  BrowserWorkflowRecord,
  BrowserWorkflowRunRecord,
  BrowserWorkflowStatus,
  BrowserActionEvidence,
  BrowserAssertionResult,
  BrowserConsoleEvent,
  BrowserNetworkEvent,
  BrowserAccessibilityFinding,
  BrowserEvidenceReference,
  BrowserExpectedOutcome,
} from './types';

interface SessionRow {
  id: string;
  owner_id: string;
  workspace_id: string | null;
  preview_id: string | null;
  browser_type: 'chromium';
  browser_version: string | null;
  status: BrowserSessionStatus;
  scope: 'preview' | 'external';
  target_origin: string;
  execution_policy_json: string;
  resource_limits_json: string;
  runtime_identifier: string | null;
  current_url: string | null;
  current_title: string | null;
  failure_reason: string | null;
  correlation_id: string;
  created_at: string;
  updated_at: string;
  last_activity_at: string;
  expires_at: string;
  stopped_at: string | null;
  revoked_at: string | null;
}

interface WorkflowRow {
  id: string;
  owner_id: string;
  session_id: string;
  workspace_id: string | null;
  preview_id: string | null;
  description: string;
  target_origin: string;
  status: BrowserWorkflowStatus;
  risk: BrowserWorkflowRecord['risk'];
  approval_required: number;
  timeout_ms: number;
  steps_json: string;
  expected_outcomes_json: string;
  correlation_id: string;
  created_at: string;
  updated_at: string;
  started_at: string | null;
  completed_at: string | null;
}

interface ApprovalRow {
  id: string;
  owner_id: string;
  workflow_id: string;
  action: 'browser.workflow.execute';
  payload_hash: string;
  status: BrowserApprovalStatus;
  requested_at: string;
  decided_at: string | null;
  expires_at: string;
  consumed_at: string | null;
  reason: string | null;
}

interface RunRow {
  id: string;
  workflow_id: string;
  owner_id: string;
  session_id: string;
  status: BrowserRunStatus;
  started_at: string;
  completed_at: string | null;
  step_results_json: string;
  assertions_json: string;
  console_json: string;
  network_json: string;
  page_errors_json: string;
  accessibility_json: string;
  evidence_json: string;
  final_url: string | null;
  final_title: string | null;
  failure_reason: string | null;
  correlation_id: string;
}

function parseJson<T>(value: string, fallback: T): T {
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

function toSession(row: SessionRow): BrowserSessionRecord {
  return {
    id: row.id,
    ownerId: row.owner_id,
    workspaceId: row.workspace_id,
    previewId: row.preview_id,
    browserType: row.browser_type,
    browserVersion: row.browser_version,
    status: row.status,
    scope: row.scope,
    targetOrigin: row.target_origin,
    executionPolicy: parseJson<BrowserExecutionPolicy>(row.execution_policy_json, {
      scope: row.scope,
      allowedOrigin: row.target_origin,
      allowedPathPrefix: '/',
      network: row.scope === 'preview' ? 'host-preview' : 'bridge',
      allowExternal: false,
      allowDownloads: false,
      allowUploads: false,
      blockPrivateNetwork: true,
      blockMetadataEndpoints: true,
      maxSteps: 30,
      maxPageElements: 200,
      maxTextChars: 20_000,
      maxConsoleEvents: 100,
      maxNetworkEvents: 100,
    }),
    resourceLimits: parseJson<BrowserResourceLimits>(row.resource_limits_json, {
      memoryMb: 1_024,
      cpuLimit: 1,
      pidsLimit: 128,
      ttlMinutes: 30,
      navigationTimeoutMs: 15_000,
      actionTimeoutMs: 5_000,
    }),
    runtimeIdentifier: row.runtime_identifier,
    currentUrl: row.current_url,
    currentTitle: row.current_title,
    failureReason: row.failure_reason,
    correlationId: row.correlation_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lastActivityAt: row.last_activity_at,
    expiresAt: row.expires_at,
    stoppedAt: row.stopped_at,
    revokedAt: row.revoked_at,
  };
}

function toWorkflow(row: WorkflowRow): BrowserWorkflowRecord {
  return {
    id: row.id,
    ownerId: row.owner_id,
    sessionId: row.session_id,
    workspaceId: row.workspace_id,
    previewId: row.preview_id,
    description: row.description,
    targetOrigin: row.target_origin,
    status: row.status,
    risk: row.risk,
    approvalRequired: row.approval_required === 1,
    timeoutMs: row.timeout_ms,
    steps: parseJson<BrowserStep[]>(row.steps_json, []),
    expectedOutcomes: parseJson<BrowserExpectedOutcome[]>(row.expected_outcomes_json, []),
    correlationId: row.correlation_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    startedAt: row.started_at,
    completedAt: row.completed_at,
  };
}

function toApproval(row: ApprovalRow): BrowserApprovalRecord {
  return {
    id: row.id,
    ownerId: row.owner_id,
    workflowId: row.workflow_id,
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

function toRun(row: RunRow): BrowserWorkflowRunRecord {
  return {
    id: row.id,
    workflowId: row.workflow_id,
    ownerId: row.owner_id,
    sessionId: row.session_id,
    status: row.status,
    startedAt: row.started_at,
    completedAt: row.completed_at,
    stepResults: parseJson<BrowserActionEvidence[]>(row.step_results_json, []),
    assertions: parseJson<BrowserAssertionResult[]>(row.assertions_json, []),
    console: parseJson<BrowserConsoleEvent[]>(row.console_json, []),
    network: parseJson<BrowserNetworkEvent[]>(row.network_json, []),
    pageErrors: parseJson<string[]>(row.page_errors_json, []),
    accessibility: parseJson<BrowserAccessibilityFinding[]>(row.accessibility_json, []),
    evidence: parseJson<BrowserEvidenceReference[]>(row.evidence_json, []),
    finalUrl: row.final_url,
    finalTitle: row.final_title,
    failureReason: row.failure_reason,
    correlationId: row.correlation_id,
  };
}

export interface BrowserRepository {
  createSession(input: BrowserSessionRecord): Promise<BrowserSessionRecord>;
  updateSession(
    ownerId: string,
    sessionId: string,
    input: Partial<BrowserSessionRecord>,
  ): Promise<BrowserSessionRecord | null>;
  getSession(ownerId: string, sessionId: string): Promise<BrowserSessionRecord | null>;
  listSessions(
    ownerId: string,
    options?: { limit?: number; previewId?: string | null },
  ): Promise<{ items: BrowserSessionRecord[]; total: number }>;
  countActiveSessions(ownerId: string): Promise<number>;
  listActiveSessions(): Promise<BrowserSessionRecord[]>;
  listExpiredSessions(now: string): Promise<BrowserSessionRecord[]>;
  countActiveWorkflows(): Promise<number>;
  createWorkflow(input: BrowserWorkflowRecord): Promise<BrowserWorkflowRecord>;
  updateWorkflow(
    ownerId: string,
    workflowId: string,
    input: Partial<BrowserWorkflowRecord>,
  ): Promise<BrowserWorkflowRecord | null>;
  getWorkflow(ownerId: string, workflowId: string): Promise<BrowserWorkflowRecord | null>;
  listWorkflows(
    ownerId: string,
    options?: { limit?: number; sessionId?: string | null },
  ): Promise<{ items: BrowserWorkflowRecord[]; total: number }>;
  createApproval(input: BrowserApprovalRecord): Promise<BrowserApprovalRecord>;
  updateApproval(
    ownerId: string,
    approvalId: string,
    input: Partial<BrowserApprovalRecord>,
  ): Promise<BrowserApprovalRecord | null>;
  getApproval(ownerId: string, approvalId: string): Promise<BrowserApprovalRecord | null>;
  listApprovals(ownerId: string, workflowId: string): Promise<BrowserApprovalRecord[]>;
  createRun(input: BrowserWorkflowRunRecord): Promise<BrowserWorkflowRunRecord>;
  updateRun(
    ownerId: string,
    runId: string,
    input: Partial<BrowserWorkflowRunRecord>,
  ): Promise<BrowserWorkflowRunRecord | null>;
  getRun(ownerId: string, runId: string): Promise<BrowserWorkflowRunRecord | null>;
  listRuns(
    ownerId: string,
    workflowId: string,
    limit?: number,
  ): Promise<BrowserWorkflowRunRecord[]>;
}

export function createSqliteBrowserRepository(
  options: { db?: DatabaseSync } = {},
): BrowserRepository {
  const db = options.db ?? getDatabase();

  return {
    async createSession(input) {
      db.prepare(
        `INSERT INTO browser_sessions (
          id, owner_id, workspace_id, preview_id, browser_type, browser_version, status,
          scope, target_origin, execution_policy_json, resource_limits_json,
          runtime_identifier, current_url, current_title, failure_reason, correlation_id,
          created_at, updated_at, last_activity_at, expires_at, stopped_at, revoked_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        input.id,
        input.ownerId,
        input.workspaceId,
        input.previewId,
        input.browserType,
        input.browserVersion,
        input.status,
        input.scope,
        input.targetOrigin,
        JSON.stringify(input.executionPolicy),
        JSON.stringify(input.resourceLimits),
        input.runtimeIdentifier,
        input.currentUrl,
        input.currentTitle,
        input.failureReason,
        input.correlationId,
        input.createdAt,
        input.updatedAt,
        input.lastActivityAt,
        input.expiresAt,
        input.stoppedAt,
        input.revokedAt,
      );
      return input;
    },

    async updateSession(ownerId, sessionId, input) {
      const current = await this.getSession(ownerId, sessionId);
      if (!current) return null;
      const next = { ...current, ...input, updatedAt: new Date().toISOString() };
      db.prepare(
        `UPDATE browser_sessions SET
          workspace_id = ?, preview_id = ?, browser_version = ?, status = ?, scope = ?,
          target_origin = ?, execution_policy_json = ?, resource_limits_json = ?,
          runtime_identifier = ?, current_url = ?, current_title = ?, failure_reason = ?,
          updated_at = ?, last_activity_at = ?, expires_at = ?, stopped_at = ?, revoked_at = ?
        WHERE owner_id = ? AND id = ?`,
      ).run(
        next.workspaceId,
        next.previewId,
        next.browserVersion,
        next.status,
        next.scope,
        next.targetOrigin,
        JSON.stringify(next.executionPolicy),
        JSON.stringify(next.resourceLimits),
        next.runtimeIdentifier,
        next.currentUrl,
        next.currentTitle,
        next.failureReason,
        next.updatedAt,
        next.lastActivityAt,
        next.expiresAt,
        next.stoppedAt,
        next.revokedAt,
        ownerId,
        sessionId,
      );
      return next;
    },

    async getSession(ownerId, sessionId) {
      const row = db
        .prepare('SELECT * FROM browser_sessions WHERE owner_id = ? AND id = ?')
        .get(ownerId, sessionId) as SessionRow | undefined;
      return row ? toSession(row) : null;
    },

    async listSessions(ownerId, options = {}) {
      const limit = Math.min(50, Math.max(1, options.limit ?? 20));
      const filter = options.previewId ? 'AND preview_id = ?' : '';
      const params = options.previewId ? [ownerId, options.previewId] : [ownerId];
      const rows = db
        .prepare(
          `SELECT * FROM browser_sessions WHERE owner_id = ? ${filter} ORDER BY updated_at DESC LIMIT ?`,
        )
        .all(...params, limit) as unknown as SessionRow[];
      const total = db
        .prepare(`SELECT COUNT(*) AS count FROM browser_sessions WHERE owner_id = ? ${filter}`)
        .get(...params) as { count: number };
      return { items: rows.map(toSession), total: Number(total.count) };
    },

    async countActiveSessions(ownerId) {
      const row = db
        .prepare(
          `SELECT COUNT(*) AS count FROM browser_sessions
           WHERE owner_id = ? AND status IN ('starting', 'ready', 'busy')`,
        )
        .get(ownerId) as { count: number };
      return Number(row.count);
    },

    async listActiveSessions() {
      const rows = db
        .prepare(
          `SELECT * FROM browser_sessions
           WHERE status IN ('starting', 'ready', 'busy') ORDER BY created_at ASC`,
        )
        .all() as unknown as SessionRow[];
      return rows.map(toSession);
    },

    async listExpiredSessions(now) {
      const rows = db
        .prepare(
          `SELECT * FROM browser_sessions
           WHERE status IN ('starting', 'ready', 'busy') AND expires_at <= ?`,
        )
        .all(now) as unknown as SessionRow[];
      return rows.map(toSession);
    },

    async countActiveWorkflows() {
      const row = db
        .prepare(
          `SELECT COUNT(*) AS count FROM browser_workflows
           WHERE status IN ('awaiting_approval', 'ready', 'running')`,
        )
        .get() as { count: number };
      return Number(row.count);
    },

    async createWorkflow(input) {
      db.prepare(
        `INSERT INTO browser_workflows (
          id, owner_id, session_id, workspace_id, preview_id, description, target_origin,
          status, risk, approval_required, timeout_ms, steps_json, expected_outcomes_json,
          correlation_id, created_at, updated_at, started_at, completed_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        input.id,
        input.ownerId,
        input.sessionId,
        input.workspaceId,
        input.previewId,
        input.description,
        input.targetOrigin,
        input.status,
        input.risk,
        input.approvalRequired ? 1 : 0,
        input.timeoutMs,
        JSON.stringify(input.steps),
        JSON.stringify(input.expectedOutcomes),
        input.correlationId,
        input.createdAt,
        input.updatedAt,
        input.startedAt,
        input.completedAt,
      );
      return input;
    },

    async updateWorkflow(ownerId, workflowId, input) {
      const current = await this.getWorkflow(ownerId, workflowId);
      if (!current) return null;
      const next = { ...current, ...input, updatedAt: new Date().toISOString() };
      db.prepare(
        `UPDATE browser_workflows SET status = ?, risk = ?, approval_required = ?,
          steps_json = ?, expected_outcomes_json = ?, started_at = ?, completed_at = ?,
          updated_at = ? WHERE owner_id = ? AND id = ?`,
      ).run(
        next.status,
        next.risk,
        next.approvalRequired ? 1 : 0,
        JSON.stringify(next.steps),
        JSON.stringify(next.expectedOutcomes),
        next.startedAt,
        next.completedAt,
        next.updatedAt,
        ownerId,
        workflowId,
      );
      return next;
    },

    async getWorkflow(ownerId, workflowId) {
      const row = db
        .prepare('SELECT * FROM browser_workflows WHERE owner_id = ? AND id = ?')
        .get(ownerId, workflowId) as WorkflowRow | undefined;
      return row ? toWorkflow(row) : null;
    },

    async listWorkflows(ownerId, options = {}) {
      const limit = Math.min(50, Math.max(1, options.limit ?? 20));
      const filter = options.sessionId ? 'AND session_id = ?' : '';
      const params = options.sessionId ? [ownerId, options.sessionId] : [ownerId];
      const rows = db
        .prepare(
          `SELECT * FROM browser_workflows WHERE owner_id = ? ${filter} ORDER BY updated_at DESC LIMIT ?`,
        )
        .all(...params, limit) as unknown as WorkflowRow[];
      const total = db
        .prepare(`SELECT COUNT(*) AS count FROM browser_workflows WHERE owner_id = ? ${filter}`)
        .get(...params) as { count: number };
      return { items: rows.map(toWorkflow), total: Number(total.count) };
    },

    async createApproval(input) {
      db.prepare(
        `INSERT INTO browser_approvals (
          id, owner_id, workflow_id, action, payload_hash, status,
          requested_at, decided_at, expires_at, consumed_at, reason
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        input.id,
        input.ownerId,
        input.workflowId,
        input.action,
        input.payloadHash,
        input.status,
        input.requestedAt,
        input.decidedAt,
        input.expiresAt,
        input.consumedAt,
        input.reason,
      );
      return input;
    },

    async updateApproval(ownerId, approvalId, input) {
      const current = await this.getApproval(ownerId, approvalId);
      if (!current) return null;
      const next = { ...current, ...input };
      db.prepare(
        `UPDATE browser_approvals SET status = ?, decided_at = ?, consumed_at = ?, reason = ?
         WHERE owner_id = ? AND id = ?`,
      ).run(next.status, next.decidedAt, next.consumedAt, next.reason, ownerId, approvalId);
      return next;
    },

    async getApproval(ownerId, approvalId) {
      const row = db
        .prepare('SELECT * FROM browser_approvals WHERE owner_id = ? AND id = ?')
        .get(ownerId, approvalId) as ApprovalRow | undefined;
      return row ? toApproval(row) : null;
    },

    async listApprovals(ownerId, workflowId) {
      const rows = db
        .prepare(
          'SELECT * FROM browser_approvals WHERE owner_id = ? AND workflow_id = ? ORDER BY requested_at DESC',
        )
        .all(ownerId, workflowId) as unknown as ApprovalRow[];
      return rows.map(toApproval);
    },

    async createRun(input) {
      db.prepare(
        `INSERT INTO browser_workflow_runs (
          id, workflow_id, owner_id, session_id, status, started_at, completed_at,
          step_results_json, assertions_json, console_json, network_json, page_errors_json,
          accessibility_json, evidence_json, final_url, final_title, failure_reason, correlation_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        input.id,
        input.workflowId,
        input.ownerId,
        input.sessionId,
        input.status,
        input.startedAt,
        input.completedAt,
        JSON.stringify(input.stepResults),
        JSON.stringify(input.assertions),
        JSON.stringify(input.console),
        JSON.stringify(input.network),
        JSON.stringify(input.pageErrors),
        JSON.stringify(input.accessibility),
        JSON.stringify(input.evidence),
        input.finalUrl,
        input.finalTitle,
        input.failureReason,
        input.correlationId,
      );
      return input;
    },

    async updateRun(ownerId, runId, input) {
      const current = await this.getRun(ownerId, runId);
      if (!current) return null;
      const next = { ...current, ...input };
      db.prepare(
        `UPDATE browser_workflow_runs SET status = ?, completed_at = ?, step_results_json = ?,
          assertions_json = ?, console_json = ?, network_json = ?, page_errors_json = ?,
          accessibility_json = ?, evidence_json = ?, final_url = ?, final_title = ?,
          failure_reason = ? WHERE owner_id = ? AND id = ?`,
      ).run(
        next.status,
        next.completedAt,
        JSON.stringify(next.stepResults),
        JSON.stringify(next.assertions),
        JSON.stringify(next.console),
        JSON.stringify(next.network),
        JSON.stringify(next.pageErrors),
        JSON.stringify(next.accessibility),
        JSON.stringify(next.evidence),
        next.finalUrl,
        next.finalTitle,
        next.failureReason,
        ownerId,
        runId,
      );
      return next;
    },

    async getRun(ownerId, runId) {
      const row = db
        .prepare('SELECT * FROM browser_workflow_runs WHERE owner_id = ? AND id = ?')
        .get(ownerId, runId) as RunRow | undefined;
      return row ? toRun(row) : null;
    },

    async listRuns(ownerId, workflowId, limit = 20) {
      const rows = db
        .prepare(
          `SELECT * FROM browser_workflow_runs WHERE owner_id = ? AND workflow_id = ?
           ORDER BY started_at DESC LIMIT ?`,
        )
        .all(ownerId, workflowId, Math.min(50, Math.max(1, limit))) as unknown as RunRow[];
      return rows.map(toRun);
    },
  };
}

let repository: BrowserRepository | null = null;

export function getBrowserRepository(): BrowserRepository {
  repository ??= createSqliteBrowserRepository();
  return repository;
}
