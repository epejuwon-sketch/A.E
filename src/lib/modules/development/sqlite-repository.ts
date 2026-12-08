/* eslint-disable @typescript-eslint/require-await -- node:sqlite is synchronous; the contract stays Promise-based. */
import type { DatabaseSync } from 'node:sqlite';

import { getDatabase } from '@/lib/db';
import { ValidationError } from '@/lib/platform/errors';

import type {
  ArtifactRecord,
  AuditRecord,
  CreateWorkspaceInput,
  DevelopmentRepository,
  DevelopmentStorageStatus,
  FileRecord,
  FileRevision,
  ProcessRecord,
  WorkspaceAccessPolicy,
  WorkspaceLimits,
  WorkspaceRecord,
  WorkspaceStatus,
} from './types';

interface WorkspaceRow {
  id: string;
  owner_id: string;
  name: string;
  description: string;
  project_type: WorkspaceRecord['projectType'];
  root_path: string;
  status: WorkspaceStatus;
  storage_limit_bytes: number;
  file_limit: number;
  file_size_limit_bytes: number;
  plan_id: string | null;
  task_id: string | null;
  access_policy_json: string;
  created_at: string;
  updated_at: string;
  last_activity_at: string;
  closed_at: string | null;
  storage_used_bytes?: number;
  file_count?: number;
  directory_count?: number;
}

interface FileRow {
  id: string;
  workspace_id: string;
  owner_id: string;
  path: string;
  kind: FileRecord['kind'];
  size_bytes: number;
  content_hash: string | null;
  revision: number;
  created_at: string;
  updated_at: string;
}

interface RevisionRow {
  id: string;
  owner_id: string;
  workspace_id: string;
  file_id: string;
  path: string;
  revision: number;
  content_hash: string;
  content: string;
  size_bytes: number;
  operation: FileRevision['operation'];
  task_id: string | null;
  process_id: string | null;
  created_at: string;
}

interface ProcessRow {
  id: string;
  owner_id: string;
  workspace_id: string;
  plan_id: string | null;
  task_id: string | null;
  command_id: string;
  executable: string;
  args_json: string;
  status: ProcessRecord['status'];
  exit_code: number | null;
  stdout: string;
  stderr: string;
  stdout_truncated: number;
  stderr_truncated: number;
  timeout_ms: number;
  memory_mb: number;
  cpu_limit: number;
  started_at: string | null;
  finished_at: string | null;
  last_output_at: string | null;
  error_code: string | null;
  error_detail: string | null;
  idempotency_key: string | null;
  correlation_id: string;
  created_at: string;
  updated_at: string;
}

interface ArtifactRow {
  id: string;
  owner_id: string;
  workspace_id: string;
  task_id: string | null;
  path: string;
  content_hash: string;
  artifact_type: ArtifactRecord['artifactType'];
  verification_status: ArtifactRecord['verificationStatus'];
  size_bytes: number;
  metadata_json: string;
  created_at: string;
  updated_at: string;
}

interface AuditRow {
  id: string;
  owner_id: string;
  workspace_id: string | null;
  task_id: string | null;
  action: string;
  outcome: AuditRecord['outcome'];
  path: string | null;
  metadata_json: string;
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

function requireId(value: string, label: string): void {
  if (!value || value.length > 128) throw new ValidationError(`${label} is not valid.`);
}

const WORKSPACE_SELECT = `
  SELECT w.*,
    COALESCE((SELECT SUM(f.size_bytes) FROM development_files f
      WHERE f.owner_id = w.owner_id AND f.workspace_id = w.id AND f.kind = 'file'), 0) AS storage_used_bytes,
    (SELECT COUNT(*) FROM development_files f
      WHERE f.owner_id = w.owner_id AND f.workspace_id = w.id AND f.kind = 'file') AS file_count,
    (SELECT COUNT(*) FROM development_files f
      WHERE f.owner_id = w.owner_id AND f.workspace_id = w.id AND f.kind = 'directory') AS directory_count
  FROM development_workspaces w
  WHERE w.owner_id = ?
`;

function toWorkspace(row: WorkspaceRow): WorkspaceRecord {
  return {
    id: row.id,
    ownerId: row.owner_id,
    name: row.name,
    description: row.description,
    projectType: row.project_type,
    status: row.status,
    storageLimitBytes: Number(row.storage_limit_bytes),
    fileLimit: Number(row.file_limit),
    fileSizeLimitBytes: Number(row.file_size_limit_bytes),
    planId: row.plan_id,
    taskId: row.task_id,
    accessPolicy: parseJson<WorkspaceAccessPolicy>(row.access_policy_json, {
      fileWrites: false,
      commandExecution: false,
      network: 'none',
      artifactRetrieval: false,
    }),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lastActivityAt: row.last_activity_at,
    closedAt: row.closed_at,
    storageUsedBytes: Number(row.storage_used_bytes ?? 0),
    fileCount: Number(row.file_count ?? 0),
    directoryCount: Number(row.directory_count ?? 0),
  };
}

function toFile(row: FileRow): FileRecord {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    ownerId: row.owner_id,
    path: row.path,
    kind: row.kind,
    sizeBytes: Number(row.size_bytes),
    contentHash: row.content_hash,
    revision: Number(row.revision),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toRevision(row: RevisionRow): FileRevision {
  return {
    id: row.id,
    ownerId: row.owner_id,
    workspaceId: row.workspace_id,
    fileId: row.file_id,
    path: row.path,
    revision: Number(row.revision),
    contentHash: row.content_hash,
    content: row.content,
    sizeBytes: Number(row.size_bytes),
    operation: row.operation,
    taskId: row.task_id,
    processId: row.process_id,
    createdAt: row.created_at,
  };
}

function toProcess(row: ProcessRow): ProcessRecord {
  return {
    id: row.id,
    ownerId: row.owner_id,
    workspaceId: row.workspace_id,
    planId: row.plan_id,
    taskId: row.task_id,
    commandId: row.command_id,
    executable: row.executable,
    args: parseJson<string[]>(row.args_json, []),
    status: row.status,
    exitCode: row.exit_code === null ? null : Number(row.exit_code),
    stdout: row.stdout,
    stderr: row.stderr,
    stdoutTruncated: row.stdout_truncated === 1,
    stderrTruncated: row.stderr_truncated === 1,
    timeoutMs: Number(row.timeout_ms),
    memoryMb: Number(row.memory_mb),
    cpuLimit: Number(row.cpu_limit),
    startedAt: row.started_at,
    finishedAt: row.finished_at,
    lastOutputAt: row.last_output_at,
    errorCode: row.error_code,
    errorDetail: row.error_detail,
    idempotencyKey: row.idempotency_key,
    correlationId: row.correlation_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toArtifact(row: ArtifactRow): ArtifactRecord {
  return {
    id: row.id,
    ownerId: row.owner_id,
    workspaceId: row.workspace_id,
    taskId: row.task_id,
    path: row.path,
    contentHash: row.content_hash,
    artifactType: row.artifact_type,
    verificationStatus: row.verification_status,
    sizeBytes: Number(row.size_bytes),
    metadata: parseJson<Record<string, unknown>>(row.metadata_json, {}),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toAudit(row: AuditRow): AuditRecord {
  return {
    id: row.id,
    ownerId: row.owner_id,
    workspaceId: row.workspace_id,
    taskId: row.task_id,
    action: row.action,
    outcome: row.outcome,
    path: row.path,
    metadata: parseJson<Record<string, unknown>>(row.metadata_json, {}),
    correlationId: row.correlation_id,
    createdAt: row.created_at,
  };
}

export interface SqliteDevelopmentRepositoryOptions {
  db?: DatabaseSync;
  now?: () => string;
  generateId?: () => string;
}

export function createSqliteDevelopmentRepository(
  options: SqliteDevelopmentRepositoryOptions = {},
): DevelopmentRepository {
  const db = options.db ?? getDatabase();
  const now = options.now ?? (() => new Date().toISOString());
  const generateId = options.generateId ?? (() => crypto.randomUUID());

  function getWorkspace(ownerId: string, workspaceId: string): WorkspaceRecord | null {
    requireId(workspaceId, 'Workspace id');
    const row = db.prepare(`${WORKSPACE_SELECT} AND w.id = ?`).get(ownerId, workspaceId) as
      WorkspaceRow | undefined;
    return row ? toWorkspace(row) : null;
  }

  return {
    async describe(): Promise<DevelopmentStorageStatus> {
      try {
        const workspaces = db
          .prepare('SELECT COUNT(*) AS count FROM development_workspaces')
          .get() as { count: number };
        const processes = db
          .prepare('SELECT COUNT(*) AS count FROM development_processes')
          .get() as { count: number };
        const artifacts = db
          .prepare('SELECT COUNT(*) AS count FROM development_artifacts')
          .get() as { count: number };
        return {
          state: 'ready',
          detail: 'Development workspace storage is available.',
          workspaceCount: Number(workspaces.count),
          processCount: Number(processes.count),
          artifactCount: Number(artifacts.count),
        };
      } catch {
        return {
          state: 'unavailable',
          detail: 'Development storage has not been migrated or cannot be read.',
          workspaceCount: 0,
          processCount: 0,
          artifactCount: 0,
        };
      }
    },

    async createWorkspace(
      ownerId: string,
      input: CreateWorkspaceInput & {
        id: string;
        rootPath: string;
        limits: WorkspaceLimits;
        accessPolicy: WorkspaceAccessPolicy;
      },
    ): Promise<WorkspaceRecord> {
      requireId(input.id, 'Workspace id');
      const timestamp = now();
      db.prepare(
        `INSERT INTO development_workspaces (
           id, owner_id, name, description, project_type, root_path, status,
           storage_limit_bytes, file_limit, file_size_limit_bytes, plan_id, task_id,
           access_policy_json, created_at, updated_at, last_activity_at
         ) VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        input.id,
        ownerId,
        input.name,
        input.description ?? '',
        input.projectType,
        input.rootPath,
        input.limits.storageLimitBytes,
        input.limits.fileLimit,
        input.limits.fileSizeLimitBytes,
        input.planId ?? null,
        input.taskId ?? null,
        JSON.stringify(input.accessPolicy),
        timestamp,
        timestamp,
        timestamp,
      );
      const created = getWorkspace(ownerId, input.id);
      if (!created) throw new Error('The workspace could not be read back.');
      return created;
    },

    async getWorkspace(ownerId: string, workspaceId: string): Promise<WorkspaceRecord | null> {
      return getWorkspace(ownerId, workspaceId);
    },

    async findWorkspaceByName(ownerId: string, name: string): Promise<WorkspaceRecord | null> {
      const row = db
        .prepare(
          `${WORKSPACE_SELECT} AND lower(w.name) = lower(?) ORDER BY w.updated_at DESC LIMIT 1`,
        )
        .get(ownerId, name) as WorkspaceRow | undefined;
      return row ? toWorkspace(row) : null;
    },

    async listWorkspaces(ownerId: string, listOptions = {}) {
      const limit = Math.min(50, Math.max(1, Math.trunc(listOptions.limit ?? 20)));
      const conditions: string[] = [];
      const parameters: Array<string | number> = [ownerId];
      if (listOptions.status) {
        conditions.push('w.status = ?');
        parameters.push(listOptions.status);
      }
      const where = conditions.length > 0 ? ` AND ${conditions.join(' AND ')}` : '';
      const rows = db
        .prepare(`${WORKSPACE_SELECT}${where} ORDER BY w.updated_at DESC LIMIT ?`)
        .all(...parameters, limit) as unknown as WorkspaceRow[];
      const total = db
        .prepare(
          `SELECT COUNT(*) AS count FROM development_workspaces w WHERE w.owner_id = ?${where}`,
        )
        .get(...parameters) as { count: number };
      return { items: rows.map(toWorkspace), total: Number(total.count) };
    },

    async updateWorkspaceStatus(
      ownerId: string,
      workspaceId: string,
      status: WorkspaceStatus,
      patch = {},
    ): Promise<WorkspaceRecord | null> {
      const timestamp = now();
      const result = db
        .prepare(
          `UPDATE development_workspaces SET status = ?, updated_at = ?,
             last_activity_at = ?, closed_at = COALESCE(?, closed_at)
           WHERE owner_id = ? AND id = ?`,
        )
        .run(status, timestamp, timestamp, patch.closedAt ?? null, ownerId, workspaceId);
      if (Number(result.changes) === 0) return null;
      return getWorkspace(ownerId, workspaceId);
    },

    async touchWorkspace(ownerId: string, workspaceId: string): Promise<void> {
      const timestamp = now();
      db.prepare(
        'UPDATE development_workspaces SET updated_at = ?, last_activity_at = ? WHERE owner_id = ? AND id = ?',
      ).run(timestamp, timestamp, ownerId, workspaceId);
    },

    async listFiles(ownerId: string, workspaceId: string): Promise<FileRecord[]> {
      const rows = db
        .prepare(
          'SELECT * FROM development_files WHERE owner_id = ? AND workspace_id = ? ORDER BY path ASC',
        )
        .all(ownerId, workspaceId) as unknown as FileRow[];
      return rows.map(toFile);
    },

    async getFile(ownerId: string, workspaceId: string, path: string): Promise<FileRecord | null> {
      const row = db
        .prepare(
          'SELECT * FROM development_files WHERE owner_id = ? AND workspace_id = ? AND path = ?',
        )
        .get(ownerId, workspaceId, path) as FileRow | undefined;
      return row ? toFile(row) : null;
    },

    async getFileById(
      ownerId: string,
      workspaceId: string,
      fileId: string,
    ): Promise<FileRecord | null> {
      const row = db
        .prepare(
          'SELECT * FROM development_files WHERE owner_id = ? AND workspace_id = ? AND id = ?',
        )
        .get(ownerId, workspaceId, fileId) as FileRow | undefined;
      return row ? toFile(row) : null;
    },

    async createFile(ownerId, input): Promise<FileRecord> {
      db.prepare(
        `INSERT INTO development_files (
           id, workspace_id, owner_id, path, kind, size_bytes, content_hash, revision, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        input.id,
        input.workspaceId,
        ownerId,
        input.path,
        input.kind,
        input.sizeBytes,
        input.contentHash,
        input.revision,
        input.createdAt,
        input.updatedAt,
      );
      const created = db
        .prepare('SELECT * FROM development_files WHERE owner_id = ? AND id = ?')
        .get(ownerId, input.id) as FileRow | undefined;
      if (!created) throw new Error('The workspace file could not be read back.');
      return toFile(created);
    },

    async updateFile(ownerId, workspaceId, fileId, patch): Promise<FileRecord | null> {
      const fields: string[] = [];
      const values: Array<string | number | null> = [];
      const add = (field: string, value: string | number | null) => {
        fields.push(`${field} = ?`);
        values.push(value);
      };
      if (patch.path !== undefined) add('path', patch.path);
      if (patch.sizeBytes !== undefined) add('size_bytes', patch.sizeBytes);
      if (patch.contentHash !== undefined) add('content_hash', patch.contentHash);
      if (patch.revision !== undefined) add('revision', patch.revision);
      add('updated_at', patch.updatedAt ?? now());
      values.push(ownerId, workspaceId, fileId);
      db.prepare(
        `UPDATE development_files SET ${fields.join(', ')} WHERE owner_id = ? AND workspace_id = ? AND id = ?`,
      ).run(...values);
      const row = db
        .prepare(
          'SELECT * FROM development_files WHERE owner_id = ? AND workspace_id = ? AND id = ?',
        )
        .get(ownerId, workspaceId, fileId) as FileRow | undefined;
      return row ? toFile(row) : null;
    },

    async createRevision(ownerId, input): Promise<FileRevision> {
      db.prepare(
        `INSERT INTO development_file_revisions (
           id, owner_id, workspace_id, file_id, path, revision, content_hash, content,
           size_bytes, operation, task_id, process_id, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        input.id,
        ownerId,
        input.workspaceId,
        input.fileId,
        input.path,
        input.revision,
        input.contentHash,
        input.content,
        input.sizeBytes,
        input.operation,
        input.taskId,
        input.processId,
        input.createdAt,
      );
      const row = db
        .prepare('SELECT * FROM development_file_revisions WHERE owner_id = ? AND id = ?')
        .get(ownerId, input.id) as RevisionRow | undefined;
      if (!row) throw new Error('The file revision could not be read back.');
      return toRevision(row);
    },

    async listRevisions(ownerId, workspaceId, fileId): Promise<FileRevision[]> {
      const rows = db
        .prepare(
          'SELECT * FROM development_file_revisions WHERE owner_id = ? AND workspace_id = ? AND file_id = ? ORDER BY revision DESC',
        )
        .all(ownerId, workspaceId, fileId) as unknown as RevisionRow[];
      return rows.map(toRevision);
    },

    async getRevision(ownerId, workspaceId, revisionId): Promise<FileRevision | null> {
      const row = db
        .prepare(
          'SELECT * FROM development_file_revisions WHERE owner_id = ? AND workspace_id = ? AND id = ?',
        )
        .get(ownerId, workspaceId, revisionId) as RevisionRow | undefined;
      return row ? toRevision(row) : null;
    },

    async createProcess(ownerId, input): Promise<ProcessRecord> {
      db.prepare(
        `INSERT INTO development_processes (
           id, owner_id, workspace_id, plan_id, task_id, command_id, executable, args_json,
           status, exit_code, stdout, stderr, stdout_truncated, stderr_truncated,
           timeout_ms, memory_mb, cpu_limit, started_at, finished_at, last_output_at,
           error_code, error_detail, idempotency_key, correlation_id, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        input.id,
        ownerId,
        input.workspaceId,
        input.planId,
        input.taskId,
        input.commandId,
        input.executable,
        JSON.stringify(input.args),
        input.status,
        input.exitCode,
        input.stdout,
        input.stderr,
        input.stdoutTruncated ? 1 : 0,
        input.stderrTruncated ? 1 : 0,
        input.timeoutMs,
        input.memoryMb,
        input.cpuLimit,
        input.startedAt,
        input.finishedAt,
        input.lastOutputAt,
        input.errorCode,
        input.errorDetail,
        input.idempotencyKey,
        input.correlationId,
        input.createdAt,
        input.updatedAt,
      );
      const row = db
        .prepare('SELECT * FROM development_processes WHERE owner_id = ? AND id = ?')
        .get(ownerId, input.id) as ProcessRow | undefined;
      if (!row) throw new Error('The process could not be read back.');
      return toProcess(row);
    },

    async getProcess(ownerId, processId): Promise<ProcessRecord | null> {
      const row = db
        .prepare('SELECT * FROM development_processes WHERE owner_id = ? AND id = ?')
        .get(ownerId, processId) as ProcessRow | undefined;
      return row ? toProcess(row) : null;
    },

    async findProcessByIdempotency(ownerId, key): Promise<ProcessRecord | null> {
      const row = db
        .prepare('SELECT * FROM development_processes WHERE owner_id = ? AND idempotency_key = ?')
        .get(ownerId, key) as ProcessRow | undefined;
      return row ? toProcess(row) : null;
    },

    async listProcesses(ownerId, workspaceId): Promise<ProcessRecord[]> {
      const rows = db
        .prepare(
          'SELECT * FROM development_processes WHERE owner_id = ? AND workspace_id = ? ORDER BY created_at DESC LIMIT 20',
        )
        .all(ownerId, workspaceId) as unknown as ProcessRow[];
      return rows.map(toProcess);
    },

    async updateProcess(ownerId, processId, patch): Promise<ProcessRecord | null> {
      const fields: string[] = [];
      const values: Array<string | number | null> = [];
      const add = (field: string, value: string | number | null) => {
        fields.push(`${field} = ?`);
        values.push(value);
      };
      const columns: Array<[keyof typeof patch, string]> = [
        ['status', 'status'],
        ['exitCode', 'exit_code'],
        ['stdout', 'stdout'],
        ['stderr', 'stderr'],
        ['stdoutTruncated', 'stdout_truncated'],
        ['stderrTruncated', 'stderr_truncated'],
        ['startedAt', 'started_at'],
        ['finishedAt', 'finished_at'],
        ['lastOutputAt', 'last_output_at'],
        ['errorCode', 'error_code'],
        ['errorDetail', 'error_detail'],
      ];
      for (const [key, column] of columns) {
        const value = patch[key];
        if (value === undefined) continue;
        add(
          column,
          typeof value === 'boolean' ? (value ? 1 : 0) : (value as string | number | null),
        );
      }
      add('updated_at', now());
      values.push(ownerId, processId);
      db.prepare(
        `UPDATE development_processes SET ${fields.join(', ')} WHERE owner_id = ? AND id = ?`,
      ).run(...values);
      return this.getProcess(ownerId, processId);
    },

    async createArtifact(ownerId, input): Promise<ArtifactRecord> {
      db.prepare(
        `INSERT INTO development_artifacts (
           id, owner_id, workspace_id, task_id, path, content_hash, artifact_type,
           verification_status, size_bytes, metadata_json, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (workspace_id, path, content_hash) DO UPDATE SET
           task_id = excluded.task_id,
           artifact_type = excluded.artifact_type,
           verification_status = excluded.verification_status,
           size_bytes = excluded.size_bytes,
           metadata_json = excluded.metadata_json,
           updated_at = excluded.updated_at`,
      ).run(
        input.id,
        ownerId,
        input.workspaceId,
        input.taskId,
        input.path,
        input.contentHash,
        input.artifactType,
        input.verificationStatus,
        input.sizeBytes,
        JSON.stringify(input.metadata),
        input.createdAt,
        input.updatedAt,
      );
      const row = db
        .prepare(
          'SELECT * FROM development_artifacts WHERE owner_id = ? AND workspace_id = ? AND path = ? AND content_hash = ?',
        )
        .get(ownerId, input.workspaceId, input.path, input.contentHash) as ArtifactRow | undefined;
      if (!row) throw new Error('The artifact could not be read back.');
      return toArtifact(row);
    },

    async getArtifact(ownerId, artifactId): Promise<ArtifactRecord | null> {
      const row = db
        .prepare('SELECT * FROM development_artifacts WHERE owner_id = ? AND id = ?')
        .get(ownerId, artifactId) as ArtifactRow | undefined;
      return row ? toArtifact(row) : null;
    },

    async listArtifacts(ownerId, workspaceId): Promise<ArtifactRecord[]> {
      const rows = db
        .prepare(
          'SELECT * FROM development_artifacts WHERE owner_id = ? AND workspace_id = ? ORDER BY created_at DESC LIMIT 50',
        )
        .all(ownerId, workspaceId) as unknown as ArtifactRow[];
      return rows.map(toArtifact);
    },

    async appendAudit(ownerId, input): Promise<AuditRecord> {
      const row: AuditRow = {
        id: generateId(),
        owner_id: ownerId,
        workspace_id: input.workspaceId,
        task_id: input.taskId,
        action: input.action,
        outcome: input.outcome,
        path: input.path,
        metadata_json: JSON.stringify(input.metadata),
        correlation_id: input.correlationId,
        created_at: now(),
      };
      db.prepare(
        `INSERT INTO development_audit (
           id, owner_id, workspace_id, task_id, action, outcome, path, metadata_json, correlation_id, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        row.id,
        row.owner_id,
        row.workspace_id,
        row.task_id,
        row.action,
        row.outcome,
        row.path,
        row.metadata_json,
        row.correlation_id,
        row.created_at,
      );
      return toAudit(row);
    },

    async listAudit(ownerId, workspaceId, limit = 50): Promise<AuditRecord[]> {
      const rows = db
        .prepare(
          'SELECT * FROM development_audit WHERE owner_id = ? AND workspace_id = ? ORDER BY created_at DESC LIMIT ?',
        )
        .all(ownerId, workspaceId, Math.min(100, Math.max(1, limit))) as unknown as AuditRow[];
      return rows.map(toAudit);
    },
  };
}

let repository: DevelopmentRepository | null = null;

export function getDevelopmentRepository(): DevelopmentRepository {
  repository ??= createSqliteDevelopmentRepository();
  return repository;
}

export function resetDevelopmentRepositoryForTests(): void {
  repository = null;
}
