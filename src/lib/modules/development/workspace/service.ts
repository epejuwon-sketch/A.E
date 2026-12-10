import { randomUUID } from 'node:crypto';
import { copyFile, lstat, mkdir, open, readFile, rename, rm } from 'node:fs/promises';
import path from 'node:path';

import { getServerEnv } from '@/lib/platform/env';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/platform/errors';
import { logger } from '@/lib/platform/logger';
import { waterflow, type WaterflowBus } from '@/lib/modules/waterflow/bus';
import { createEnvelope, WATERFLOW_TOPICS } from '@/lib/modules/waterflow/events';

import {
  assertProjectScriptAllowed,
  commandDefinition,
  type CommandDefinition,
} from '../policies/commands';
import {
  assertExpectedHash,
  assertTextContent,
  assertTextFile,
  contentHash,
} from '../policies/files';
import {
  ensureParentDirectory,
  ensureWorkspaceRoot,
  resolveWorkspacePath,
} from '../policies/paths';
import type { CommandRunner, RunningCommand } from '../commands/runner';
import { getCommandRunner } from '../commands/runner';
import { getDevelopmentEnvironment, type DevelopmentEnvironment } from '../environment/status';
import { inspectDependencies, type DependencyReport } from '../policies/dependencies';
import { getDevelopmentRepository } from '../sqlite-repository';
import type {
  ArtifactRecord,
  ArtifactType,
  CreateFileInput,
  CreateWorkspaceInput,
  DevelopmentRepository,
  DevelopmentStatus,
  EditFileInput,
  FileReadResult,
  FileRecord,
  FileRevision,
  ProcessRecord,
  WorkspaceDetail,
  WorkspaceManifest,
  WorkspaceRecord,
  WorkspaceStatus,
} from '../types';

export interface DevelopmentService {
  status(): Promise<DevelopmentStatus>;
  createWorkspace(ownerId: string, input: CreateWorkspaceInput): Promise<WorkspaceRecord>;
  getWorkspace(ownerId: string, workspaceId: string): Promise<WorkspaceDetail | null>;
  listWorkspaces(
    ownerId: string,
    options?: { status?: WorkspaceStatus | null; limit?: number },
  ): Promise<{ items: WorkspaceRecord[]; total: number }>;
  closeWorkspace(ownerId: string, workspaceId: string): Promise<WorkspaceRecord>;
  createFile(ownerId: string, workspaceId: string, input: CreateFileInput): Promise<FileRecord>;
  readFile(ownerId: string, workspaceId: string, filePath: string): Promise<FileReadResult>;
  replaceFile(ownerId: string, workspaceId: string, input: CreateFileInput): Promise<FileRecord>;
  editFile(ownerId: string, workspaceId: string, input: EditFileInput): Promise<FileRecord>;
  createDirectory(ownerId: string, workspaceId: string, dirPath: string): Promise<FileRecord>;
  listFiles(ownerId: string, workspaceId: string): Promise<FileRecord[]>;
  inspectFile(ownerId: string, workspaceId: string, filePath: string): Promise<FileReadResult>;
  renameFile(
    ownerId: string,
    workspaceId: string,
    input: { path: string; newPath: string; expectedHash?: string | null; taskId?: string | null },
  ): Promise<FileRecord>;
  copyFile(
    ownerId: string,
    workspaceId: string,
    input: { path: string; newPath: string; expectedHash?: string | null; taskId?: string | null },
  ): Promise<FileRecord>;
  manifest(ownerId: string, workspaceId: string): Promise<WorkspaceManifest>;
  listRevisions(ownerId: string, workspaceId: string, filePath: string): Promise<FileRevision[]>;
  compareRevisions(
    ownerId: string,
    workspaceId: string,
    revisionA: string,
    revisionB: string,
  ): Promise<{ a: FileRevision; b: FileRevision }>;
  restoreRevision(
    ownerId: string,
    workspaceId: string,
    revisionId: string,
    expectedHash?: string | null,
  ): Promise<FileRecord>;
  runCommand(
    ownerId: string,
    workspaceId: string,
    input: {
      commandId: string;
      planId?: string | null;
      taskId?: string | null;
      idempotencyKey?: string | null;
      correlationId?: string | null;
      projectPath?: string | null;
    },
  ): Promise<ProcessRecord>;
  inspectProcess(ownerId: string, processId: string): Promise<ProcessRecord | null>;
  listProcesses(ownerId: string, workspaceId: string): Promise<ProcessRecord[]>;
  cancelProcess(ownerId: string, processId: string): Promise<ProcessRecord>;
  registerArtifact(
    ownerId: string,
    workspaceId: string,
    input: {
      path: string;
      artifactType: ArtifactType;
      taskId?: string | null;
      verificationStatus?: ArtifactRecord['verificationStatus'];
      metadata?: Record<string, unknown>;
    },
  ): Promise<ArtifactRecord>;
  inspectArtifact(
    ownerId: string,
    artifactId: string,
  ): Promise<{
    artifact: ArtifactRecord;
    integrity: 'verified' | 'missing' | 'changed';
  }>;
  readArtifact(
    ownerId: string,
    artifactId: string,
  ): Promise<{
    artifact: ArtifactRecord;
    content: string | null;
    integrity: 'verified' | 'missing' | 'changed';
  }>;
  listArtifacts(ownerId: string, workspaceId: string): Promise<ArtifactRecord[]>;
  inspectDependencies(ownerId: string, workspaceId: string): Promise<DependencyReport>;
  audit(
    ownerId: string,
    workspaceId: string | null,
    action: string,
    outcome: 'allowed' | 'blocked' | 'failed' | 'completed',
    metadata?: Record<string, unknown>,
    filePath?: string | null,
    taskId?: string | null,
  ): Promise<void>;
}

export interface DevelopmentServiceOptions {
  repository?: DevelopmentRepository;
  environment?: DevelopmentEnvironment;
  runner?: CommandRunner;
  bus?: WaterflowBus;
  now?: () => Date;
}

function toManifest(workspace: WorkspaceRecord, files: FileRecord[]): WorkspaceManifest {
  return {
    workspaceId: workspace.id,
    generatedAt: new Date().toISOString(),
    fileCount: workspace.fileCount,
    directoryCount: workspace.directoryCount,
    totalBytes: workspace.storageUsedBytes,
    entries: files.map((file) => ({
      path: file.path,
      kind: file.kind,
      sizeBytes: file.sizeBytes,
      hash: file.contentHash,
    })),
  };
}

const MAX_WORKSPACES_PER_OWNER = 20;

export function createDevelopmentService(
  options: DevelopmentServiceOptions = {},
): DevelopmentService {
  const repository = options.repository ?? getDevelopmentRepository();
  const environment = options.environment ?? getDevelopmentEnvironment();
  const runner = options.runner ?? getCommandRunner();
  const now = options.now ?? (() => new Date());
  const bus = options.bus ?? waterflow;
  const running = new Map<string, RunningCommand>();

  function publish(
    topic: (typeof WATERFLOW_TOPICS)[keyof typeof WATERFLOW_TOPICS],
    payload: Record<string, unknown>,
  ): void {
    void bus.publish(createEnvelope(topic, 'development.service', payload));
  }

  async function audit(
    ownerId: string,
    workspaceId: string | null,
    action: string,
    outcome: 'allowed' | 'blocked' | 'failed' | 'completed',
    metadata: Record<string, unknown> = {},
    filePath: string | null = null,
    taskId: string | null = null,
  ): Promise<void> {
    try {
      await repository.appendAudit(ownerId, {
        workspaceId,
        taskId,
        action,
        outcome,
        path: filePath,
        metadata,
        correlationId: randomUUID(),
      });
    } catch (error) {
      logger.warn('development.audit_failed', {
        action,
        error: error instanceof Error ? error.message : undefined,
      });
    }
  }

  async function requireWorkspace(ownerId: string, workspaceId: string): Promise<WorkspaceRecord> {
    const workspace = await repository.getWorkspace(ownerId, workspaceId);
    if (!workspace) throw new NotFoundError('Development workspace not found.');
    return workspace;
  }

  async function requireActiveWorkspace(
    ownerId: string,
    workspaceId: string,
  ): Promise<WorkspaceRecord> {
    const workspace = await requireWorkspace(ownerId, workspaceId);
    if (workspace.status !== 'active') {
      throw new ConflictError('This development workspace is closed or unavailable.');
    }
    return workspace;
  }

  function checkStorage(
    workspace: WorkspaceRecord,
    nextBytes: number,
    previousBytes = 0,
    addingFile = true,
  ): void {
    if (nextBytes > workspace.fileSizeLimitBytes) {
      throw new ValidationError(
        `The file exceeds this workspace's ${workspace.fileSizeLimitBytes}-byte limit.`,
      );
    }
    if (workspace.storageUsedBytes - previousBytes + nextBytes > workspace.storageLimitBytes) {
      throw new ValidationError('This workspace would exceed its storage limit.');
    }
    if (addingFile && workspace.fileCount >= workspace.fileLimit) {
      throw new ValidationError('This workspace would exceed its file-count limit.');
    }
  }

  async function atomicWrite(target: string, content: string): Promise<void> {
    const directory = path.dirname(target);
    const temporary = path.join(directory, `.ae-tmp-${randomUUID()}`);
    const handle = await open(temporary, 'wx', 0o600);
    try {
      await handle.writeFile(content, 'utf8');
      await handle.sync();
    } finally {
      await handle.close();
    }
    try {
      const targetInfo = await lstat(target).catch(() => null);
      if (targetInfo?.isSymbolicLink()) {
        throw new ValidationError('Symbolic links are not allowed inside a development workspace.');
      }
      await rename(temporary, target);
    } catch (error) {
      await rm(temporary, { force: true });
      throw error;
    }
  }

  async function readTextFile(
    ownerId: string,
    workspace: WorkspaceRecord,
    filePath: string,
  ): Promise<FileReadResult> {
    const resolved = await resolveWorkspacePath(
      environment.workspaceRoot(ownerId, workspace.id),
      filePath,
    );
    const info = await lstat(resolved.absolute);
    if (info.isSymbolicLink()) {
      throw new ValidationError('Symbolic links are not allowed inside a development workspace.');
    }
    if (!info.isFile()) throw new ValidationError('The requested path is not a file.');
    const record = await repository.getFile(ownerId, workspace.id, resolved.relative);
    if (!record) throw new NotFoundError('File is not tracked in this workspace.');
    const content = await readFile(resolved.absolute, 'utf8');
    return {
      file: record,
      content,
      consistent: contentHash(content) === record.contentHash,
    };
  }

  async function createRevision(
    ownerId: string,
    workspaceId: string,
    fileId: string,
    filePath: string,
    revision: number,
    content: string,
    operation: FileRevision['operation'],
    taskId: string | null,
    processId: string | null,
  ): Promise<void> {
    await repository.createRevision(ownerId, {
      id: randomUUID(),
      workspaceId,
      fileId,
      path: filePath,
      revision,
      contentHash: contentHash(content),
      content,
      sizeBytes: Buffer.byteLength(content, 'utf8'),
      operation,
      taskId,
      processId,
      createdAt: now().toISOString(),
    });
  }

  async function replaceInternal(
    ownerId: string,
    workspace: WorkspaceRecord,
    filePath: string,
    content: string,
    operation: 'replace' | 'edit' | 'restore',
    expectedHash: string | null | undefined,
    taskId: string | null,
    processId: string | null,
  ): Promise<FileRecord> {
    const resolved = await resolveWorkspacePath(
      environment.workspaceRoot(ownerId, workspace.id),
      filePath,
    );
    const existing = await repository.getFile(ownerId, workspace.id, resolved.relative);
    if (!existing || existing.kind !== 'file') throw new NotFoundError('File not found.');
    const current = await readTextFile(ownerId, workspace, resolved.relative);
    assertExpectedHash(expectedHash, current.file.contentHash);
    assertTextContent(content, workspace.fileSizeLimitBytes);
    checkStorage(workspace, Buffer.byteLength(content, 'utf8'), existing.sizeBytes, false);
    await ensureParentDirectory(
      environment.workspaceRoot(ownerId, workspace.id),
      resolved.absolute,
    );
    await atomicWrite(resolved.absolute, content);
    const nextRevision = existing.revision + 1;
    const updated = await repository.updateFile(ownerId, workspace.id, existing.id, {
      sizeBytes: Buffer.byteLength(content, 'utf8'),
      contentHash: contentHash(content),
      revision: nextRevision,
      updatedAt: now().toISOString(),
    });
    if (!updated) throw new Error('The file record could not be updated.');
    await createRevision(
      ownerId,
      workspace.id,
      existing.id,
      resolved.relative,
      nextRevision,
      content,
      operation,
      taskId,
      processId,
    );
    await repository.touchWorkspace(ownerId, workspace.id);
    await audit(
      ownerId,
      workspace.id,
      `development.file.${operation}`,
      'completed',
      {
        revision: nextRevision,
      },
      resolved.relative,
      taskId,
    );
    publish(
      operation === 'restore'
        ? WATERFLOW_TOPICS.developmentFileRestored
        : WATERFLOW_TOPICS.developmentFileUpdated,
      { workspaceId: workspace.id, path: resolved.relative, revision: nextRevision },
    );
    return updated;
  }

  return {
    status: () => environment.status(),

    async createWorkspace(ownerId, input): Promise<WorkspaceRecord> {
      const name = input.name.trim();
      if (name.length < 2 || name.length > 80) {
        throw new ValidationError('Workspace names must be between 2 and 80 characters.');
      }
      if (input.description && input.description.length > 500) {
        throw new ValidationError('Workspace descriptions are limited to 500 characters.');
      }
      const existing = await repository.listWorkspaces(ownerId, { limit: 1 });
      if (existing.total >= MAX_WORKSPACES_PER_OWNER) {
        throw new ConflictError(
          `This owner already has the maximum of ${MAX_WORKSPACES_PER_OWNER} workspaces. Close or remove an unused workspace before creating another.`,
        );
      }
      const workspaceId = randomUUID();
      const root = environment.workspaceRoot(ownerId, workspaceId);
      await ensureWorkspaceRoot(root);
      const limits = environment.limits();
      const workspace = await repository.createWorkspace(ownerId, {
        ...input,
        name,
        id: workspaceId,
        rootPath: root,
        limits,
        accessPolicy: {
          fileWrites: true,
          commandExecution: true,
          network: 'none',
          artifactRetrieval: true,
        },
      });
      await audit(ownerId, workspace.id, 'development.workspace.created', 'completed', {
        projectType: workspace.projectType,
      });
      publish(WATERFLOW_TOPICS.developmentWorkspaceCreated, {
        workspaceId: workspace.id,
        projectType: workspace.projectType,
      });
      return workspace;
    },

    async getWorkspace(ownerId, workspaceId): Promise<WorkspaceDetail | null> {
      const workspace = await repository.getWorkspace(ownerId, workspaceId);
      if (!workspace) return null;
      const [files, processes, artifacts] = await Promise.all([
        repository.listFiles(ownerId, workspaceId),
        repository.listProcesses(ownerId, workspaceId),
        repository.listArtifacts(ownerId, workspaceId),
      ]);
      return {
        ...workspace,
        files,
        processes,
        artifacts,
        manifest: toManifest(workspace, files),
      };
    },

    async listWorkspaces(ownerId, listOptions = {}) {
      return repository.listWorkspaces(ownerId, listOptions);
    },

    async closeWorkspace(ownerId, workspaceId): Promise<WorkspaceRecord> {
      const workspace = await requireActiveWorkspace(ownerId, workspaceId);
      const closed = await repository.updateWorkspaceStatus(ownerId, workspace.id, 'closed', {
        closedAt: now().toISOString(),
      });
      if (!closed) throw new Error('The workspace could not be closed.');
      await audit(ownerId, workspace.id, 'development.workspace.closed', 'completed');
      publish(WATERFLOW_TOPICS.developmentWorkspaceClosed, { workspaceId: workspace.id });
      return closed;
    },

    async createFile(ownerId, workspaceId, input): Promise<FileRecord> {
      const workspace = await requireActiveWorkspace(ownerId, workspaceId);
      if (!workspace.accessPolicy.fileWrites) {
        throw new ConflictError('File writes are disabled for this workspace.');
      }
      const resolved = await resolveWorkspacePath(
        environment.workspaceRoot(ownerId, workspace.id),
        input.path,
      );
      assertTextFile(resolved.relative);
      assertTextContent(input.content, workspace.fileSizeLimitBytes);
      const existing = await repository.getFile(ownerId, workspace.id, resolved.relative);
      if (existing) throw new ConflictError('A file or directory already exists at that path.');
      const info = await lstat(resolved.absolute).catch(() => null);
      if (info) throw new ConflictError('A file or directory already exists at that path.');
      checkStorage(workspace, Buffer.byteLength(input.content, 'utf8'));
      await ensureParentDirectory(
        environment.workspaceRoot(ownerId, workspace.id),
        resolved.absolute,
      );
      await atomicWrite(resolved.absolute, input.content);
      let created: FileRecord;
      try {
        created = await repository.createFile(ownerId, {
          id: randomUUID(),
          workspaceId: workspace.id,
          path: resolved.relative,
          kind: 'file',
          sizeBytes: Buffer.byteLength(input.content, 'utf8'),
          contentHash: contentHash(input.content),
          revision: 1,
          createdAt: now().toISOString(),
          updatedAt: now().toISOString(),
        });
      } catch (error) {
        await rm(resolved.absolute, { force: true });
        throw error;
      }
      await createRevision(
        ownerId,
        workspace.id,
        created.id,
        resolved.relative,
        1,
        input.content,
        'create',
        input.taskId ?? null,
        input.processId ?? null,
      );
      await repository.touchWorkspace(ownerId, workspace.id);
      await audit(
        ownerId,
        workspace.id,
        'development.file.created',
        'completed',
        {},
        resolved.relative,
        input.taskId ?? null,
      );
      publish(WATERFLOW_TOPICS.developmentFileCreated, {
        workspaceId: workspace.id,
        path: resolved.relative,
        revision: 1,
      });
      return created;
    },

    async readFile(ownerId, workspaceId, filePath): Promise<FileReadResult> {
      const workspace = await requireWorkspace(ownerId, workspaceId);
      const result = await readTextFile(ownerId, workspace, filePath);
      await audit(ownerId, workspace.id, 'development.file.read', 'allowed', {}, result.file.path);
      publish(WATERFLOW_TOPICS.developmentFileRead, {
        workspaceId: workspace.id,
        path: result.file.path,
      });
      return result;
    },

    async replaceFile(ownerId, workspaceId, input): Promise<FileRecord> {
      const workspace = await requireActiveWorkspace(ownerId, workspaceId);
      return replaceInternal(
        ownerId,
        workspace,
        input.path,
        input.content,
        'replace',
        input.expectedHash,
        input.taskId ?? null,
        input.processId ?? null,
      );
    },

    async editFile(ownerId, workspaceId, input): Promise<FileRecord> {
      const workspace = await requireActiveWorkspace(ownerId, workspaceId);
      const current = await readTextFile(ownerId, workspace, input.path);
      assertExpectedHash(input.expectedHash, current.file.contentHash);
      if (input.oldText.length === 0) throw new ValidationError('Text to replace is required.');
      const index = current.content.indexOf(input.oldText);
      if (index < 0) throw new ValidationError('The text to replace was not found in the file.');
      if (!input.replaceAll && current.content.indexOf(input.oldText, index + 1) >= 0) {
        throw new ValidationError('The text occurs more than once; request replaceAll explicitly.');
      }
      const next = input.replaceAll
        ? current.content.split(input.oldText).join(input.newText)
        : `${current.content.slice(0, index)}${input.newText}${current.content.slice(index + input.oldText.length)}`;
      return replaceInternal(
        ownerId,
        workspace,
        input.path,
        next,
        'edit',
        input.expectedHash,
        input.taskId ?? null,
        input.processId ?? null,
      );
    },

    async createDirectory(ownerId, workspaceId, dirPath): Promise<FileRecord> {
      const workspace = await requireActiveWorkspace(ownerId, workspaceId);
      const resolved = await resolveWorkspacePath(
        environment.workspaceRoot(ownerId, workspace.id),
        dirPath,
      );
      const existing = await repository.getFile(ownerId, workspace.id, resolved.relative);
      const physical = await lstat(resolved.absolute).catch(() => null);
      if (existing || physical) {
        throw new ConflictError('A file or directory already exists at that path.');
      }
      checkStorage(workspace, 0, 0, true);
      await ensureParentDirectory(
        environment.workspaceRoot(ownerId, workspace.id),
        resolved.absolute,
      );
      await mkdir(resolved.absolute, { mode: 0o700 });
      const created = await repository.createFile(ownerId, {
        id: randomUUID(),
        workspaceId: workspace.id,
        path: resolved.relative,
        kind: 'directory',
        sizeBytes: 0,
        contentHash: null,
        revision: 1,
        createdAt: now().toISOString(),
        updatedAt: now().toISOString(),
      });
      await repository.touchWorkspace(ownerId, workspace.id);
      await audit(
        ownerId,
        workspace.id,
        'development.directory.created',
        'completed',
        {},
        resolved.relative,
      );
      return created;
    },

    async listFiles(ownerId, workspaceId): Promise<FileRecord[]> {
      const workspace = await requireWorkspace(ownerId, workspaceId);
      return repository.listFiles(ownerId, workspace.id);
    },

    async inspectFile(ownerId, workspaceId, filePath): Promise<FileReadResult> {
      const workspace = await requireWorkspace(ownerId, workspaceId);
      return readTextFile(ownerId, workspace, filePath);
    },

    async renameFile(ownerId, workspaceId, input): Promise<FileRecord> {
      const workspace = await requireActiveWorkspace(ownerId, workspaceId);
      const root = environment.workspaceRoot(ownerId, workspace.id);
      const source = await resolveWorkspacePath(root, input.path);
      const target = await resolveWorkspacePath(root, input.newPath);
      assertTextFile(target.relative);
      const file = await repository.getFile(ownerId, workspace.id, source.relative);
      if (!file || file.kind !== 'file') throw new NotFoundError('File not found.');
      assertExpectedHash(input.expectedHash, file.contentHash);
      if (
        (await repository.getFile(ownerId, workspace.id, target.relative)) ||
        (await lstat(target.absolute).catch(() => null))
      ) {
        throw new ConflictError('The destination already exists.');
      }
      const current = await readFile(source.absolute, 'utf8');
      await ensureParentDirectory(root, target.absolute);
      await rename(source.absolute, target.absolute);
      const nextRevision = file.revision + 1;
      const updated = await repository.updateFile(ownerId, workspace.id, file.id, {
        path: target.relative,
        revision: nextRevision,
        updatedAt: now().toISOString(),
      });
      if (!updated) throw new Error('The renamed file could not be updated.');
      await createRevision(
        ownerId,
        workspace.id,
        file.id,
        target.relative,
        nextRevision,
        current,
        'rename',
        input.taskId ?? null,
        null,
      );
      await repository.touchWorkspace(ownerId, workspace.id);
      await audit(
        ownerId,
        workspace.id,
        'development.file.renamed',
        'completed',
        {
          from: source.relative,
          to: target.relative,
        },
        target.relative,
        input.taskId ?? null,
      );
      return updated;
    },

    async copyFile(ownerId, workspaceId, input): Promise<FileRecord> {
      const workspace = await requireActiveWorkspace(ownerId, workspaceId);
      const root = environment.workspaceRoot(ownerId, workspace.id);
      const source = await resolveWorkspacePath(root, input.path);
      const target = await resolveWorkspacePath(root, input.newPath);
      assertTextFile(target.relative);
      const file = await repository.getFile(ownerId, workspace.id, source.relative);
      if (!file || file.kind !== 'file') throw new NotFoundError('File not found.');
      assertExpectedHash(input.expectedHash, file.contentHash);
      if (
        (await repository.getFile(ownerId, workspace.id, target.relative)) ||
        (await lstat(target.absolute).catch(() => null))
      ) {
        throw new ConflictError('The destination already exists.');
      }
      const current = await readFile(source.absolute, 'utf8');
      assertTextContent(current, workspace.fileSizeLimitBytes);
      checkStorage(workspace, Buffer.byteLength(current, 'utf8'));
      await ensureParentDirectory(root, target.absolute);
      await copyFile(source.absolute, target.absolute);
      const created = await repository.createFile(ownerId, {
        id: randomUUID(),
        workspaceId: workspace.id,
        path: target.relative,
        kind: 'file',
        sizeBytes: Buffer.byteLength(current, 'utf8'),
        contentHash: contentHash(current),
        revision: 1,
        createdAt: now().toISOString(),
        updatedAt: now().toISOString(),
      });
      await createRevision(
        ownerId,
        workspace.id,
        created.id,
        target.relative,
        1,
        current,
        'copy',
        input.taskId ?? null,
        null,
      );
      await repository.touchWorkspace(ownerId, workspace.id);
      await audit(
        ownerId,
        workspace.id,
        'development.file.copied',
        'completed',
        {
          from: source.relative,
          to: target.relative,
        },
        target.relative,
        input.taskId ?? null,
      );
      return created;
    },

    async manifest(ownerId, workspaceId): Promise<WorkspaceManifest> {
      const workspace = await requireWorkspace(ownerId, workspaceId);
      const files = await repository.listFiles(ownerId, workspace.id);
      return toManifest(workspace, files);
    },

    async listRevisions(ownerId, workspaceId, filePath): Promise<FileRevision[]> {
      const workspace = await requireWorkspace(ownerId, workspaceId);
      const resolved = await resolveWorkspacePath(
        environment.workspaceRoot(ownerId, workspace.id),
        filePath,
      );
      const file = await repository.getFile(ownerId, workspace.id, resolved.relative);
      if (!file) throw new NotFoundError('File not found.');
      return repository.listRevisions(ownerId, workspace.id, file.id);
    },

    async compareRevisions(ownerId, workspaceId, revisionA, revisionB) {
      const workspace = await requireWorkspace(ownerId, workspaceId);
      const [a, b] = await Promise.all([
        repository.getRevision(ownerId, workspace.id, revisionA),
        repository.getRevision(ownerId, workspace.id, revisionB),
      ]);
      if (!a || !b) throw new NotFoundError('A file revision was not found.');
      return { a, b };
    },

    async restoreRevision(ownerId, workspaceId, revisionId, expectedHash): Promise<FileRecord> {
      const workspace = await requireActiveWorkspace(ownerId, workspaceId);
      const revision = await repository.getRevision(ownerId, workspace.id, revisionId);
      if (!revision) throw new NotFoundError('File revision not found.');
      return replaceInternal(
        ownerId,
        workspace,
        revision.path,
        revision.content,
        'restore',
        expectedHash,
        revision.taskId,
        revision.processId,
      );
    },

    async runCommand(ownerId, workspaceId, input): Promise<ProcessRecord> {
      const workspace = await requireActiveWorkspace(ownerId, workspaceId);
      if (!workspace.accessPolicy.commandExecution) {
        throw new ConflictError('Command execution is disabled for this workspace.');
      }
      if (input.idempotencyKey) {
        const existing = await repository.findProcessByIdempotency(ownerId, input.idempotencyKey);
        if (existing) return existing;
      }
      const env = getServerEnv();
      const timestamp = now().toISOString();
      const processId = randomUUID();
      const correlationId = input.correlationId ?? randomUUID();
      let definition: CommandDefinition;
      const projectPath = input.projectPath?.trim().replaceAll('\\', '/') ?? '';
      if (
        projectPath.length > 200 ||
        projectPath.startsWith('/') ||
        projectPath.split('/').some((part) => part === '..' || part === '.')
      ) {
        throw new ValidationError('The command project path is not safe.');
      }
      try {
        definition = commandDefinition(input.commandId);
        if (definition.script) {
          const root = environment.workspaceRoot(ownerId, workspace.id);
          const manifestPath = projectPath ? `${projectPath}/package.json` : 'package.json';
          const packageFile = await resolveWorkspacePath(root, manifestPath);
          const packageJson = JSON.parse(await readFile(packageFile.absolute, 'utf8')) as unknown;
          assertProjectScriptAllowed(input.commandId, packageJson);
        }
      } catch (error) {
        const detail = error instanceof Error ? error.message : 'The command was rejected.';
        const blocked = await repository.createProcess(ownerId, {
          id: processId,
          workspaceId: workspace.id,
          planId: input.planId ?? null,
          taskId: input.taskId ?? null,
          commandId: input.commandId,
          executable: 'blocked',
          args: [],
          status: 'blocked',
          exitCode: null,
          stdout: '',
          stderr: '',
          stdoutTruncated: false,
          stderrTruncated: false,
          timeoutMs: env.A_E_DEVELOPMENT_COMMAND_TIMEOUT_MS,
          memoryMb: env.A_E_DEVELOPMENT_COMMAND_MEMORY_MB,
          cpuLimit: env.A_E_DEVELOPMENT_COMMAND_CPUS,
          startedAt: null,
          finishedAt: timestamp,
          lastOutputAt: null,
          errorCode: 'command_rejected',
          errorDetail: detail,
          idempotencyKey: input.idempotencyKey ?? null,
          correlationId,
          createdAt: timestamp,
          updatedAt: timestamp,
        });
        await audit(
          ownerId,
          workspace.id,
          'development.command.rejected',
          'blocked',
          {
            commandId: input.commandId,
            detail,
          },
          null,
          input.taskId ?? null,
        );
        return blocked;
      }

      const created = await repository.createProcess(ownerId, {
        id: processId,
        workspaceId: workspace.id,
        planId: input.planId ?? null,
        taskId: input.taskId ?? null,
        commandId: definition.id,
        executable: definition.executable,
        args: definition.args,
        status: 'queued',
        exitCode: null,
        stdout: '',
        stderr: '',
        stdoutTruncated: false,
        stderrTruncated: false,
        timeoutMs: env.A_E_DEVELOPMENT_COMMAND_TIMEOUT_MS,
        memoryMb: env.A_E_DEVELOPMENT_COMMAND_MEMORY_MB,
        cpuLimit: env.A_E_DEVELOPMENT_COMMAND_CPUS,
        startedAt: null,
        finishedAt: null,
        lastOutputAt: null,
        errorCode: null,
        errorDetail: null,
        idempotencyKey: input.idempotencyKey ?? null,
        correlationId,
        createdAt: timestamp,
        updatedAt: timestamp,
      });

      const runnerStatus = await runner.status();
      if (runnerStatus.state !== 'ready') {
        const blocked = await repository.updateProcess(ownerId, created.id, {
          status: 'blocked',
          finishedAt: now().toISOString(),
          errorCode: 'sandbox_unavailable',
          errorDetail: runnerStatus.detail,
        });
        await audit(
          ownerId,
          workspace.id,
          'development.command.blocked',
          'blocked',
          {
            commandId: definition.id,
            detail: runnerStatus.detail,
          },
          null,
          input.taskId ?? null,
        );
        return blocked ?? created;
      }

      let runningCommand: RunningCommand;
      try {
        runningCommand = await runner.start({
          processId: created.id,
          workspaceRoot: environment.workspaceRoot(ownerId, workspace.id),
          executable: definition.executable,
          args: definition.args,
          workdir: projectPath || undefined,
          timeoutMs: created.timeoutMs,
          memoryMb: created.memoryMb,
          cpuLimit: created.cpuLimit,
        });
      } catch (error) {
        const detail =
          error instanceof Error ? error.message : 'The isolated runner failed to start.';
        const failed = await repository.updateProcess(ownerId, created.id, {
          status: 'failed',
          finishedAt: now().toISOString(),
          errorCode: 'runner_unavailable',
          errorDetail: detail,
        });
        await audit(
          ownerId,
          workspace.id,
          'development.command.failed',
          'failed',
          { detail },
          null,
          input.taskId ?? null,
        );
        return failed ?? created;
      }

      running.set(created.id, runningCommand);
      await repository.updateProcess(ownerId, created.id, {
        status: 'running',
        startedAt: now().toISOString(),
        lastOutputAt: now().toISOString(),
      });
      await audit(
        ownerId,
        workspace.id,
        'development.command.requested',
        'allowed',
        {
          commandId: definition.id,
        },
        null,
        input.taskId ?? null,
      );
      publish(WATERFLOW_TOPICS.developmentCommandRequested, {
        workspaceId: workspace.id,
        processId: created.id,
        commandId: definition.id,
      });
      publish(WATERFLOW_TOPICS.developmentProcessStarted, {
        workspaceId: workspace.id,
        processId: created.id,
        commandId: definition.id,
      });

      const result = await runningCommand.result;
      running.delete(created.id);
      const status: ProcessRecord['status'] = result.cancelled
        ? 'cancelled'
        : result.timedOut
          ? 'timed_out'
          : result.exitCode === 0
            ? 'completed'
            : 'failed';
      const finishedAt = now().toISOString();
      const updated = await repository.updateProcess(ownerId, created.id, {
        status,
        exitCode: result.exitCode,
        stdout: result.stdout,
        stderr: result.stderr,
        stdoutTruncated: result.stdoutTruncated,
        stderrTruncated: result.stderrTruncated,
        finishedAt,
        lastOutputAt: finishedAt,
        errorCode: result.errorCode,
        errorDetail: result.errorDetail,
      });
      await audit(
        ownerId,
        workspace.id,
        `development.process.${status}`,
        status === 'completed' ? 'completed' : 'failed',
        {
          commandId: definition.id,
          exitCode: result.exitCode,
          timedOut: result.timedOut,
          cancelled: result.cancelled,
        },
        null,
        input.taskId ?? null,
      );
      publish(
        status === 'completed'
          ? WATERFLOW_TOPICS.developmentProcessCompleted
          : status === 'cancelled'
            ? WATERFLOW_TOPICS.developmentProcessCancelled
            : WATERFLOW_TOPICS.developmentProcessFailed,
        {
          workspaceId: workspace.id,
          processId: created.id,
          commandId: definition.id,
          status,
          exitCode: result.exitCode,
        },
      );
      if (!updated) throw new Error('The process result could not be persisted.');
      return updated;
    },

    async inspectProcess(ownerId, processId): Promise<ProcessRecord | null> {
      const process = await repository.getProcess(ownerId, processId);
      if (!process) return null;
      if (process.status === 'running' && !running.has(process.id)) {
        return (
          (await repository.updateProcess(ownerId, process.id, {
            status: 'interrupted',
            finishedAt: now().toISOString(),
            errorCode: 'process_interrupted',
            errorDetail:
              'The process is no longer attached to this server. Partial output is preserved; rerun after review.',
          })) ?? process
        );
      }
      return process;
    },

    async listProcesses(ownerId, workspaceId): Promise<ProcessRecord[]> {
      return repository.listProcesses(ownerId, workspaceId);
    },

    async cancelProcess(ownerId, processId): Promise<ProcessRecord> {
      const process = await repository.getProcess(ownerId, processId);
      if (!process) throw new NotFoundError('Process not found.');
      const active = running.get(process.id);
      if (!active) {
        throw new ConflictError('This process is not currently running.');
      }
      await active.cancel();
      const cancelled = await repository.updateProcess(ownerId, process.id, {
        status: 'cancelled',
        finishedAt: now().toISOString(),
        errorCode: 'cancelled',
        errorDetail: 'The owner cancelled this process.',
      });
      if (!cancelled) throw new Error('The cancelled process could not be updated.');
      await audit(
        ownerId,
        process.workspaceId,
        'development.process.cancelled',
        'completed',
        {
          commandId: process.commandId,
        },
        null,
        process.taskId,
      );
      publish(WATERFLOW_TOPICS.developmentProcessCancelled, {
        workspaceId: process.workspaceId,
        processId: process.id,
        commandId: process.commandId,
      });
      return cancelled;
    },

    async registerArtifact(ownerId, workspaceId, input): Promise<ArtifactRecord> {
      const workspace = await requireWorkspace(ownerId, workspaceId);
      const resolved = await resolveWorkspacePath(
        environment.workspaceRoot(ownerId, workspace.id),
        input.path,
      );
      const info = await lstat(resolved.absolute).catch(() => null);
      if (!info || !info.isFile() || info.isSymbolicLink()) {
        throw new NotFoundError('Artifact file not found.');
      }
      const content = await readFile(resolved.absolute, 'utf8');
      const hash = contentHash(content);
      const timestamp = now().toISOString();
      const artifact = await repository.createArtifact(ownerId, {
        id: randomUUID(),
        workspaceId: workspace.id,
        taskId: input.taskId ?? null,
        path: resolved.relative,
        contentHash: hash,
        artifactType: input.artifactType,
        verificationStatus: input.verificationStatus ?? 'unverified',
        sizeBytes: Buffer.byteLength(content, 'utf8'),
        metadata: input.metadata ?? {},
        createdAt: timestamp,
        updatedAt: timestamp,
      });
      await audit(
        ownerId,
        workspace.id,
        'development.artifact.created',
        'completed',
        {
          artifactType: artifact.artifactType,
        },
        resolved.relative,
        input.taskId ?? null,
      );
      publish(WATERFLOW_TOPICS.developmentArtifactCreated, {
        workspaceId: workspace.id,
        artifactId: artifact.id,
        artifactType: artifact.artifactType,
      });
      return artifact;
    },

    async inspectArtifact(ownerId, artifactId) {
      const artifact = await repository.getArtifact(ownerId, artifactId);
      if (!artifact) throw new NotFoundError('Artifact not found.');
      const workspace = await requireWorkspace(ownerId, artifact.workspaceId);
      const resolved = await resolveWorkspacePath(
        environment.workspaceRoot(ownerId, workspace.id),
        artifact.path,
      );
      try {
        const content = await readFile(resolved.absolute, 'utf8');
        return {
          artifact,
          integrity:
            contentHash(content) === artifact.contentHash
              ? ('verified' as const)
              : ('changed' as const),
        };
      } catch {
        return { artifact, integrity: 'missing' as const };
      }
    },

    async readArtifact(ownerId, artifactId) {
      const inspected = await this.inspectArtifact(ownerId, artifactId);
      if (inspected.integrity !== 'verified') {
        return { ...inspected, content: null };
      }
      const workspace = await requireWorkspace(ownerId, inspected.artifact.workspaceId);
      const resolved = await resolveWorkspacePath(
        environment.workspaceRoot(ownerId, workspace.id),
        inspected.artifact.path,
      );
      const content = await readFile(resolved.absolute, 'utf8');
      return { ...inspected, content };
    },

    async listArtifacts(ownerId, workspaceId): Promise<ArtifactRecord[]> {
      const workspace = await requireWorkspace(ownerId, workspaceId);
      return repository.listArtifacts(ownerId, workspace.id);
    },

    async inspectDependencies(ownerId, workspaceId): Promise<DependencyReport> {
      const workspace = await requireWorkspace(ownerId, workspaceId);
      return inspectDependencies(environment.workspaceRoot(ownerId, workspace.id));
    },

    async audit(
      ownerId,
      workspaceId,
      action,
      outcome,
      metadata = {},
      filePath = null,
      taskId = null,
    ) {
      await audit(ownerId, workspaceId, action, outcome, metadata, filePath, taskId);
    },
  };
}

let service: DevelopmentService | null = null;

export function getDevelopmentService(): DevelopmentService {
  service ??= createDevelopmentService();
  return service;
}

export function resetDevelopmentServiceForTests(): void {
  service = null;
}
