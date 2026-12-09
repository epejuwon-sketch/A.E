/* eslint-disable @typescript-eslint/require-await -- node:sqlite is synchronous; the contract stays Promise-based. */
import type { DatabaseSync } from 'node:sqlite';

import { getDatabase } from '@/lib/db';
import { ValidationError } from '@/lib/platform/errors';

import type {
  DebugReportRecord,
  DependencyInstallRecord,
  ProjectProfileRecord,
  ServiceHealthRecord,
  ServiceRecord,
  TestRunRecord,
  WorkspaceDatabaseRecord,
} from './types';

interface ProfileRow {
  workspace_id: string;
  owner_id: string;
  framework_id: string | null;
  framework_version: string | null;
  package_manager: 'npm';
  inspection_json: string;
  template_id: string | null;
  created_at: string;
  updated_at: string;
}

interface DependencyRow {
  id: string;
  owner_id: string;
  workspace_id: string;
  status: DependencyInstallRecord['status'];
  package_manager: 'npm';
  registry: string;
  project_path: string;
  plan_json: string;
  process_id: string | null;
  lockfile_hash: string | null;
  stdout: string;
  stderr: string;
  error_code: string | null;
  error_detail: string | null;
  created_at: string;
  updated_at: string;
}

interface ServiceRow {
  id: string;
  owner_id: string;
  workspace_id: string;
  name: string;
  service_type: ServiceRecord['serviceType'];
  framework_id: string;
  project_path: string;
  start_command_id: string;
  socket_path: string | null;
  internal_port: number | null;
  state: ServiceRecord['state'];
  health_status: ServiceRecord['healthStatus'];
  runtime_identifier: string | null;
  resource_limits_json: string;
  dependencies_json: string;
  failure_reason: string | null;
  created_at: string;
  updated_at: string;
  last_activity_at: string;
  started_at: string | null;
  stopped_at: string | null;
  expires_at: string;
}

interface ServiceHealthRow {
  id: string;
  owner_id: string;
  service_id: string;
  checked_at: string;
  state: ServiceHealthRecord['state'];
  http_status: number | null;
  latency_ms: number | null;
  detail: string;
}

interface DatabaseRow {
  id: string;
  owner_id: string;
  workspace_id: string;
  engine: WorkspaceDatabaseRecord['engine'];
  state: WorkspaceDatabaseRecord['state'];
  relative_path: string | null;
  credential_ref: string | null;
  connection_kind: WorkspaceDatabaseRecord['connectionKind'];
  created_at: string;
  updated_at: string;
}

interface TestRunRow {
  id: string;
  owner_id: string;
  workspace_id: string;
  process_id: string | null;
  command_id: string;
  framework_id: string | null;
  status: TestRunRecord['status'];
  exit_code: number | null;
  passed_count: number | null;
  failed_count: number | null;
  skipped_count: number | null;
  duration_ms: number | null;
  output: string;
  created_at: string;
}

interface DebugRow {
  id: string;
  owner_id: string;
  workspace_id: string;
  service_id: string | null;
  source: string;
  category: string;
  severity: DebugReportRecord['severity'];
  summary: string;
  evidence_json: string;
  analysis_json: string;
  status: DebugReportRecord['status'];
  created_at: string;
  updated_at: string;
}

function parseJson<T>(value: string, fallback: T): T {
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

function id(value: string, label: string): string {
  if (!value || value.length > 128) throw new ValidationError(`${label} is not valid.`);
  return value;
}

function toProfile(row: ProfileRow): ProjectProfileRecord {
  return {
    workspaceId: row.workspace_id,
    ownerId: row.owner_id,
    frameworkId: row.framework_id,
    frameworkVersion: row.framework_version,
    packageManager: row.package_manager,
    inspection: parseJson(row.inspection_json, {}),
    templateId: row.template_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toDependency(row: DependencyRow): DependencyInstallRecord {
  return {
    id: row.id,
    ownerId: row.owner_id,
    workspaceId: row.workspace_id,
    status: row.status,
    packageManager: row.package_manager,
    registry: row.registry,
    projectPath: row.project_path,
    plan: parseJson(row.plan_json, {}),
    processId: row.process_id,
    lockfileHash: row.lockfile_hash,
    stdout: row.stdout,
    stderr: row.stderr,
    errorCode: row.error_code,
    errorDetail: row.error_detail,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toService(row: ServiceRow): ServiceRecord {
  return {
    id: row.id,
    ownerId: row.owner_id,
    workspaceId: row.workspace_id,
    name: row.name,
    serviceType: row.service_type,
    frameworkId: row.framework_id,
    projectPath: row.project_path,
    startCommandId: row.start_command_id,
    socketPath: row.socket_path,
    internalPort: row.internal_port,
    state: row.state,
    healthStatus: row.health_status,
    runtimeIdentifier: row.runtime_identifier,
    resourceLimits: parseJson(row.resource_limits_json, {
      memoryMb: 512,
      cpuLimit: 1,
      pidsLimit: 128,
    }),
    dependencies: parseJson(row.dependencies_json, []),
    failureReason: row.failure_reason,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lastActivityAt: row.last_activity_at,
    startedAt: row.started_at,
    stoppedAt: row.stopped_at,
    expiresAt: row.expires_at,
  };
}

function toHealth(row: ServiceHealthRow): ServiceHealthRecord {
  return {
    id: row.id,
    ownerId: row.owner_id,
    serviceId: row.service_id,
    checkedAt: row.checked_at,
    state: row.state,
    httpStatus: row.http_status,
    latencyMs: row.latency_ms,
    detail: row.detail,
  };
}

function toDatabase(row: DatabaseRow): WorkspaceDatabaseRecord {
  return {
    id: row.id,
    ownerId: row.owner_id,
    workspaceId: row.workspace_id,
    engine: row.engine,
    state: row.state,
    relativePath: row.relative_path,
    credentialRef: row.credential_ref,
    connectionKind: row.connection_kind,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toTestRun(row: TestRunRow): TestRunRecord {
  return {
    id: row.id,
    ownerId: row.owner_id,
    workspaceId: row.workspace_id,
    processId: row.process_id,
    commandId: row.command_id,
    frameworkId: row.framework_id,
    status: row.status,
    exitCode: row.exit_code,
    passedCount: row.passed_count,
    failedCount: row.failed_count,
    skippedCount: row.skipped_count,
    durationMs: row.duration_ms,
    output: row.output,
    createdAt: row.created_at,
  };
}

function toDebug(row: DebugRow): DebugReportRecord {
  return {
    id: row.id,
    ownerId: row.owner_id,
    workspaceId: row.workspace_id,
    serviceId: row.service_id,
    source: row.source,
    category: row.category,
    severity: row.severity,
    summary: row.summary,
    evidence: parseJson(row.evidence_json, {}),
    analysis: parseJson(row.analysis_json, {}),
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export interface ProjectRepository {
  upsertProfile(input: ProjectProfileRecord): Promise<ProjectProfileRecord>;
  getProfile(ownerId: string, workspaceId: string): Promise<ProjectProfileRecord | null>;
  createDependency(input: DependencyInstallRecord): Promise<DependencyInstallRecord>;
  updateDependency(
    ownerId: string,
    id: string,
    patch: Partial<Omit<DependencyInstallRecord, 'id' | 'ownerId' | 'workspaceId' | 'createdAt'>>,
  ): Promise<DependencyInstallRecord | null>;
  getDependency(ownerId: string, id: string): Promise<DependencyInstallRecord | null>;
  listDependencies(
    ownerId: string,
    workspaceId: string,
    limit?: number,
  ): Promise<DependencyInstallRecord[]>;
  createService(input: ServiceRecord): Promise<ServiceRecord>;
  getService(ownerId: string, id: string): Promise<ServiceRecord | null>;
  listServices(ownerId: string, workspaceId: string): Promise<ServiceRecord[]>;
  updateService(
    ownerId: string,
    id: string,
    patch: Partial<Omit<ServiceRecord, 'id' | 'ownerId' | 'workspaceId' | 'createdAt'>>,
  ): Promise<ServiceRecord | null>;
  createServiceHealth(input: ServiceHealthRecord): Promise<ServiceHealthRecord>;
  listServiceHealth(
    ownerId: string,
    serviceId: string,
    limit?: number,
  ): Promise<ServiceHealthRecord[]>;
  upsertDatabase(input: WorkspaceDatabaseRecord): Promise<WorkspaceDatabaseRecord>;
  getDatabase(
    ownerId: string,
    workspaceId: string,
    engine: WorkspaceDatabaseRecord['engine'],
  ): Promise<WorkspaceDatabaseRecord | null>;
  listDatabases(ownerId: string, workspaceId: string): Promise<WorkspaceDatabaseRecord[]>;
  createTestRun(input: TestRunRecord): Promise<TestRunRecord>;
  listTestRuns(ownerId: string, workspaceId: string, limit?: number): Promise<TestRunRecord[]>;
  createDebugReport(input: DebugReportRecord): Promise<DebugReportRecord>;
  updateDebugReport(
    ownerId: string,
    id: string,
    patch: Partial<Omit<DebugReportRecord, 'id' | 'ownerId' | 'workspaceId' | 'createdAt'>>,
  ): Promise<DebugReportRecord | null>;
  getDebugReport(ownerId: string, id: string): Promise<DebugReportRecord | null>;
  listDebugReports(
    ownerId: string,
    workspaceId: string,
    limit?: number,
  ): Promise<DebugReportRecord[]>;
}

export function createSqliteProjectRepository({ db }: { db: DatabaseSync }): ProjectRepository {
  return {
    async upsertProfile(input) {
      id(input.ownerId, 'Owner id');
      id(input.workspaceId, 'Workspace id');
      db.prepare(
        `INSERT INTO development_project_profiles
          (workspace_id, owner_id, framework_id, framework_version, package_manager, inspection_json, template_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(workspace_id) DO UPDATE SET
           owner_id = excluded.owner_id,
           framework_id = excluded.framework_id,
           framework_version = excluded.framework_version,
           package_manager = excluded.package_manager,
           inspection_json = excluded.inspection_json,
           template_id = excluded.template_id,
           updated_at = excluded.updated_at`,
      ).run(
        input.workspaceId,
        input.ownerId,
        input.frameworkId,
        input.frameworkVersion,
        input.packageManager,
        JSON.stringify(input.inspection),
        input.templateId,
        input.createdAt,
        input.updatedAt,
      );
      const row = db
        .prepare(
          'SELECT * FROM development_project_profiles WHERE workspace_id = ? AND owner_id = ?',
        )
        .get(input.workspaceId, input.ownerId) as unknown as ProfileRow | undefined;
      if (!row) throw new Error('The project profile could not be stored.');
      return toProfile(row);
    },

    async getProfile(ownerId, workspaceId) {
      const row = db
        .prepare(
          'SELECT * FROM development_project_profiles WHERE workspace_id = ? AND owner_id = ?',
        )
        .get(workspaceId, ownerId) as unknown as ProfileRow | undefined;
      return row ? toProfile(row) : null;
    },

    async createDependency(input) {
      db.prepare(
        `INSERT INTO development_dependency_installs
          (id, owner_id, workspace_id, status, package_manager, registry, project_path, plan_json, process_id, lockfile_hash, stdout, stderr, error_code, error_detail, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        input.id,
        input.ownerId,
        input.workspaceId,
        input.status,
        input.packageManager,
        input.registry,
        input.projectPath,
        JSON.stringify(input.plan),
        input.processId,
        input.lockfileHash,
        input.stdout,
        input.stderr,
        input.errorCode,
        input.errorDetail,
        input.createdAt,
        input.updatedAt,
      );
      return input;
    },

    async updateDependency(ownerId, dependencyId, patch) {
      const current = await this.getDependency(ownerId, dependencyId);
      if (!current) return null;
      const next = { ...current, ...patch, updatedAt: patch.updatedAt ?? new Date().toISOString() };
      db.prepare(
        `UPDATE development_dependency_installs SET
          status = ?, process_id = ?, lockfile_hash = ?, stdout = ?, stderr = ?, error_code = ?, error_detail = ?, updated_at = ?
         WHERE id = ? AND owner_id = ?`,
      ).run(
        next.status,
        next.processId,
        next.lockfileHash,
        next.stdout,
        next.stderr,
        next.errorCode,
        next.errorDetail,
        next.updatedAt,
        dependencyId,
        ownerId,
      );
      return next;
    },

    async getDependency(ownerId, dependencyId) {
      const row = db
        .prepare('SELECT * FROM development_dependency_installs WHERE id = ? AND owner_id = ?')
        .get(dependencyId, ownerId) as unknown as DependencyRow | undefined;
      return row ? toDependency(row) : null;
    },

    async listDependencies(ownerId, workspaceId, limit = 20) {
      const rows = db
        .prepare(
          'SELECT * FROM development_dependency_installs WHERE owner_id = ? AND workspace_id = ? ORDER BY created_at DESC LIMIT ?',
        )
        .all(ownerId, workspaceId, Math.min(100, Math.max(1, limit))) as unknown as DependencyRow[];
      return rows.map(toDependency);
    },

    async createService(input) {
      db.prepare(
        `INSERT INTO development_services
          (id, owner_id, workspace_id, name, service_type, framework_id, project_path, start_command_id, socket_path, internal_port, state, health_status, runtime_identifier, resource_limits_json, dependencies_json, failure_reason, created_at, updated_at, last_activity_at, started_at, stopped_at, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        input.id,
        input.ownerId,
        input.workspaceId,
        input.name,
        input.serviceType,
        input.frameworkId,
        input.projectPath,
        input.startCommandId,
        input.socketPath,
        input.internalPort,
        input.state,
        input.healthStatus,
        input.runtimeIdentifier,
        JSON.stringify(input.resourceLimits),
        JSON.stringify(input.dependencies),
        input.failureReason,
        input.createdAt,
        input.updatedAt,
        input.lastActivityAt,
        input.startedAt,
        input.stoppedAt,
        input.expiresAt,
      );
      return input;
    },

    async getService(ownerId, serviceId) {
      const row = db
        .prepare('SELECT * FROM development_services WHERE id = ? AND owner_id = ?')
        .get(serviceId, ownerId) as unknown as ServiceRow | undefined;
      return row ? toService(row) : null;
    },

    async listServices(ownerId, workspaceId) {
      const rows = db
        .prepare(
          'SELECT * FROM development_services WHERE owner_id = ? AND workspace_id = ? ORDER BY created_at DESC',
        )
        .all(ownerId, workspaceId) as unknown as ServiceRow[];
      return rows.map(toService);
    },

    async updateService(ownerId, serviceId, patch) {
      const current = await this.getService(ownerId, serviceId);
      if (!current) return null;
      const next = { ...current, ...patch, updatedAt: patch.updatedAt ?? new Date().toISOString() };
      db.prepare(
        `UPDATE development_services SET
          name = ?, service_type = ?, framework_id = ?, project_path = ?, start_command_id = ?, socket_path = ?, internal_port = ?, state = ?, health_status = ?, runtime_identifier = ?, resource_limits_json = ?, dependencies_json = ?, failure_reason = ?, updated_at = ?, last_activity_at = ?, started_at = ?, stopped_at = ?, expires_at = ?
         WHERE id = ? AND owner_id = ?`,
      ).run(
        next.name,
        next.serviceType,
        next.frameworkId,
        next.projectPath,
        next.startCommandId,
        next.socketPath,
        next.internalPort,
        next.state,
        next.healthStatus,
        next.runtimeIdentifier,
        JSON.stringify(next.resourceLimits),
        JSON.stringify(next.dependencies),
        next.failureReason,
        next.updatedAt,
        next.lastActivityAt,
        next.startedAt,
        next.stoppedAt,
        next.expiresAt,
        serviceId,
        ownerId,
      );
      return next;
    },

    async createServiceHealth(input) {
      db.prepare(
        `INSERT INTO development_service_health
          (id, owner_id, service_id, checked_at, state, http_status, latency_ms, detail)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        input.id,
        input.ownerId,
        input.serviceId,
        input.checkedAt,
        input.state,
        input.httpStatus,
        input.latencyMs,
        input.detail,
      );
      return input;
    },

    async listServiceHealth(ownerId, serviceId, limit = 20) {
      const rows = db
        .prepare(
          'SELECT * FROM development_service_health WHERE owner_id = ? AND service_id = ? ORDER BY checked_at DESC LIMIT ?',
        )
        .all(
          ownerId,
          serviceId,
          Math.min(100, Math.max(1, limit)),
        ) as unknown as ServiceHealthRow[];
      return rows.map(toHealth);
    },

    async upsertDatabase(input) {
      db.prepare(
        `INSERT INTO development_databases
          (id, owner_id, workspace_id, engine, state, relative_path, credential_ref, connection_kind, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(owner_id, workspace_id, engine) DO UPDATE SET
           state = excluded.state,
           relative_path = excluded.relative_path,
           credential_ref = excluded.credential_ref,
           connection_kind = excluded.connection_kind,
           updated_at = excluded.updated_at`,
      ).run(
        input.id,
        input.ownerId,
        input.workspaceId,
        input.engine,
        input.state,
        input.relativePath,
        input.credentialRef,
        input.connectionKind,
        input.createdAt,
        input.updatedAt,
      );
      const stored = await this.getDatabase(input.ownerId, input.workspaceId, input.engine);
      if (!stored) throw new Error('The workspace database could not be stored.');
      return stored;
    },

    async getDatabase(ownerId, workspaceId, engine) {
      const row = db
        .prepare(
          'SELECT * FROM development_databases WHERE owner_id = ? AND workspace_id = ? AND engine = ?',
        )
        .get(ownerId, workspaceId, engine) as unknown as DatabaseRow | undefined;
      return row ? toDatabase(row) : null;
    },

    async listDatabases(ownerId, workspaceId) {
      const rows = db
        .prepare(
          'SELECT * FROM development_databases WHERE owner_id = ? AND workspace_id = ? ORDER BY created_at DESC',
        )
        .all(ownerId, workspaceId) as unknown as DatabaseRow[];
      return rows.map(toDatabase);
    },

    async createTestRun(input) {
      db.prepare(
        `INSERT INTO development_test_runs
          (id, owner_id, workspace_id, process_id, command_id, framework_id, status, exit_code, passed_count, failed_count, skipped_count, duration_ms, output, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        input.id,
        input.ownerId,
        input.workspaceId,
        input.processId,
        input.commandId,
        input.frameworkId,
        input.status,
        input.exitCode,
        input.passedCount,
        input.failedCount,
        input.skippedCount,
        input.durationMs,
        input.output,
        input.createdAt,
      );
      return input;
    },

    async listTestRuns(ownerId, workspaceId, limit = 20) {
      const rows = db
        .prepare(
          'SELECT * FROM development_test_runs WHERE owner_id = ? AND workspace_id = ? ORDER BY created_at DESC LIMIT ?',
        )
        .all(ownerId, workspaceId, Math.min(100, Math.max(1, limit))) as unknown as TestRunRow[];
      return rows.map(toTestRun);
    },

    async createDebugReport(input) {
      db.prepare(
        `INSERT INTO development_debug_reports
          (id, owner_id, workspace_id, service_id, source, category, severity, summary, evidence_json, analysis_json, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        input.id,
        input.ownerId,
        input.workspaceId,
        input.serviceId,
        input.source,
        input.category,
        input.severity,
        input.summary,
        JSON.stringify(input.evidence),
        JSON.stringify(input.analysis),
        input.status,
        input.createdAt,
        input.updatedAt,
      );
      return input;
    },

    async updateDebugReport(ownerId, reportId, patch) {
      const current = await this.getDebugReport(ownerId, reportId);
      if (!current) return null;
      const next = { ...current, ...patch, updatedAt: patch.updatedAt ?? new Date().toISOString() };
      db.prepare(
        `UPDATE development_debug_reports SET
          service_id = ?, source = ?, category = ?, severity = ?, summary = ?, evidence_json = ?, analysis_json = ?, status = ?, updated_at = ?
         WHERE id = ? AND owner_id = ?`,
      ).run(
        next.serviceId,
        next.source,
        next.category,
        next.severity,
        next.summary,
        JSON.stringify(next.evidence),
        JSON.stringify(next.analysis),
        next.status,
        next.updatedAt,
        reportId,
        ownerId,
      );
      return next;
    },

    async getDebugReport(ownerId, reportId) {
      const row = db
        .prepare('SELECT * FROM development_debug_reports WHERE id = ? AND owner_id = ?')
        .get(reportId, ownerId) as unknown as DebugRow | undefined;
      return row ? toDebug(row) : null;
    },

    async listDebugReports(ownerId, workspaceId, limit = 20) {
      const rows = db
        .prepare(
          'SELECT * FROM development_debug_reports WHERE owner_id = ? AND workspace_id = ? ORDER BY created_at DESC LIMIT ?',
        )
        .all(ownerId, workspaceId, Math.min(100, Math.max(1, limit))) as unknown as DebugRow[];
      return rows.map(toDebug);
    },
  };
}

let repository: ProjectRepository | null = null;

export function getProjectRepository(): ProjectRepository {
  repository ??= createSqliteProjectRepository({ db: getDatabase() });
  return repository;
}

export function resetProjectRepositoryForTests(): void {
  repository = null;
}
