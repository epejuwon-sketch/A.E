export const PROJECT_TYPES = [
  'website',
  'web_application',
  'mobile_application',
  'game',
  'script',
  'data_analysis',
  'documentation',
  'design_prototype',
  'creative_3d',
] as const;
export type ProjectType = (typeof PROJECT_TYPES)[number];

export const WORKSPACE_STATUSES = ['creating', 'active', 'closed', 'blocked', 'failed'] as const;
export type WorkspaceStatus = (typeof WORKSPACE_STATUSES)[number];

export const FILE_KINDS = ['file', 'directory'] as const;
export type FileKind = (typeof FILE_KINDS)[number];

export const FILE_OPERATIONS = ['create', 'replace', 'edit', 'rename', 'copy', 'restore'] as const;
export type FileOperation = (typeof FILE_OPERATIONS)[number];

export const PROCESS_STATUSES = [
  'queued',
  'starting',
  'running',
  'completed',
  'failed',
  'timed_out',
  'cancelled',
  'interrupted',
  'blocked',
] as const;
export type ProcessStatus = (typeof PROCESS_STATUSES)[number];

export const ARTIFACT_TYPES = [
  'source',
  'project',
  'test_report',
  'build_output',
  'documentation',
  'data_output',
  'configuration_template',
  'preview_metadata',
] as const;
export type ArtifactType = (typeof ARTIFACT_TYPES)[number];

export const VERIFICATION_STATUSES = ['unverified', 'passed', 'failed', 'unavailable'] as const;
export type VerificationStatus = (typeof VERIFICATION_STATUSES)[number];

export const AUDIT_OUTCOMES = ['allowed', 'blocked', 'failed', 'completed'] as const;
export type AuditOutcome = (typeof AUDIT_OUTCOMES)[number];

export interface WorkspaceAccessPolicy {
  fileWrites: boolean;
  commandExecution: boolean;
  network: 'none';
  artifactRetrieval: boolean;
}

export interface WorkspaceRecord {
  id: string;
  ownerId: string;
  name: string;
  description: string;
  projectType: ProjectType;
  status: WorkspaceStatus;
  storageLimitBytes: number;
  fileLimit: number;
  fileSizeLimitBytes: number;
  planId: string | null;
  taskId: string | null;
  accessPolicy: WorkspaceAccessPolicy;
  createdAt: string;
  updatedAt: string;
  lastActivityAt: string;
  closedAt: string | null;
  storageUsedBytes: number;
  fileCount: number;
  directoryCount: number;
}

export interface WorkspaceDetail extends WorkspaceRecord {
  files: FileRecord[];
  processes: ProcessRecord[];
  artifacts: ArtifactRecord[];
  manifest: WorkspaceManifest;
}

export interface WorkspaceManifest {
  workspaceId: string;
  generatedAt: string;
  fileCount: number;
  directoryCount: number;
  totalBytes: number;
  entries: Array<{ path: string; kind: FileKind; sizeBytes: number; hash: string | null }>;
}

export interface FileRecord {
  id: string;
  workspaceId: string;
  ownerId: string;
  path: string;
  kind: FileKind;
  sizeBytes: number;
  contentHash: string | null;
  revision: number;
  createdAt: string;
  updatedAt: string;
}

export interface FileRevision {
  id: string;
  ownerId: string;
  workspaceId: string;
  fileId: string;
  path: string;
  revision: number;
  contentHash: string;
  content: string;
  sizeBytes: number;
  operation: FileOperation;
  taskId: string | null;
  processId: string | null;
  createdAt: string;
}

export interface ProcessRecord {
  id: string;
  ownerId: string;
  workspaceId: string;
  planId: string | null;
  taskId: string | null;
  commandId: string;
  executable: string;
  args: string[];
  status: ProcessStatus;
  exitCode: number | null;
  stdout: string;
  stderr: string;
  stdoutTruncated: boolean;
  stderrTruncated: boolean;
  timeoutMs: number;
  memoryMb: number;
  cpuLimit: number;
  startedAt: string | null;
  finishedAt: string | null;
  lastOutputAt: string | null;
  errorCode: string | null;
  errorDetail: string | null;
  idempotencyKey: string | null;
  correlationId: string;
  createdAt: string;
  updatedAt: string;
}

export interface ArtifactRecord {
  id: string;
  ownerId: string;
  workspaceId: string;
  taskId: string | null;
  path: string;
  contentHash: string;
  artifactType: ArtifactType;
  verificationStatus: VerificationStatus;
  sizeBytes: number;
  metadata: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface AuditRecord {
  id: string;
  ownerId: string;
  workspaceId: string | null;
  taskId: string | null;
  action: string;
  outcome: AuditOutcome;
  path: string | null;
  metadata: Record<string, unknown>;
  correlationId: string;
  createdAt: string;
}

export interface CreateWorkspaceInput {
  name: string;
  description?: string;
  projectType: ProjectType;
  planId?: string | null;
  taskId?: string | null;
}

export interface CreateFileInput {
  path: string;
  content: string;
  expectedHash?: string | null;
  taskId?: string | null;
  processId?: string | null;
}

export type ReplaceFileInput = CreateFileInput;

export interface EditFileInput {
  path: string;
  oldText: string;
  newText: string;
  replaceAll?: boolean;
  expectedHash?: string | null;
  taskId?: string | null;
  processId?: string | null;
}

export interface RenameFileInput {
  path: string;
  newPath: string;
  expectedHash?: string | null;
  taskId?: string | null;
}

export interface CopyFileInput {
  path: string;
  newPath: string;
  expectedHash?: string | null;
  taskId?: string | null;
}

export interface FileReadResult {
  file: FileRecord;
  content: string;
  consistent: boolean;
}

export interface WorkspaceLimits {
  storageLimitBytes: number;
  fileLimit: number;
  fileSizeLimitBytes: number;
}

export interface DevelopmentStorageStatus {
  state: 'ready' | 'unavailable';
  detail: string;
  workspaceCount: number;
  processCount: number;
  artifactCount: number;
}

export interface CommandRunnerStatus {
  state: 'ready' | 'blocked' | 'unavailable';
  provider: 'docker';
  detail: string;
  image: string | null;
  network: 'none';
  isolation: string[];
}

export interface PreviewStatus {
  state: 'ready' | 'unavailable' | 'blocked';
  provider: string;
  detail: string;
  url: string | null;
  capabilities?: string[];
}

export interface DevelopmentStatus {
  state: 'ready' | 'degraded' | 'blocked' | 'unavailable';
  detail: string;
  storage: DevelopmentStorageStatus;
  commandRunner: CommandRunnerStatus;
  preview: PreviewStatus;
  limits: WorkspaceLimits;
  executionAdapters: number;
}

export interface DevelopmentRepository {
  describe(): Promise<DevelopmentStorageStatus>;
  createWorkspace(
    ownerId: string,
    input: CreateWorkspaceInput & {
      id: string;
      rootPath: string;
      limits: WorkspaceLimits;
      accessPolicy: WorkspaceAccessPolicy;
    },
  ): Promise<WorkspaceRecord>;
  getWorkspace(ownerId: string, workspaceId: string): Promise<WorkspaceRecord | null>;
  findWorkspaceByName(ownerId: string, name: string): Promise<WorkspaceRecord | null>;
  listWorkspaces(
    ownerId: string,
    options?: { status?: WorkspaceStatus | null; limit?: number },
  ): Promise<{ items: WorkspaceRecord[]; total: number }>;
  updateWorkspaceStatus(
    ownerId: string,
    workspaceId: string,
    status: WorkspaceStatus,
    patch?: { closedAt?: string | null },
  ): Promise<WorkspaceRecord | null>;
  touchWorkspace(ownerId: string, workspaceId: string): Promise<void>;
  listFiles(ownerId: string, workspaceId: string): Promise<FileRecord[]>;
  getFile(ownerId: string, workspaceId: string, path: string): Promise<FileRecord | null>;
  getFileById(ownerId: string, workspaceId: string, fileId: string): Promise<FileRecord | null>;
  createFile(
    ownerId: string,
    input: {
      id: string;
      workspaceId: string;
      path: string;
      kind: FileKind;
      sizeBytes: number;
      contentHash: string | null;
      revision: number;
      createdAt: string;
      updatedAt: string;
    },
  ): Promise<FileRecord>;
  updateFile(
    ownerId: string,
    workspaceId: string,
    fileId: string,
    patch: {
      path?: string;
      sizeBytes?: number;
      contentHash?: string | null;
      revision?: number;
      updatedAt?: string;
    },
  ): Promise<FileRecord | null>;
  createRevision(
    ownerId: string,
    input: Omit<FileRevision, 'ownerId' | 'createdAt'> & { createdAt: string },
  ): Promise<FileRevision>;
  listRevisions(ownerId: string, workspaceId: string, fileId: string): Promise<FileRevision[]>;
  getRevision(
    ownerId: string,
    workspaceId: string,
    revisionId: string,
  ): Promise<FileRevision | null>;
  createProcess(ownerId: string, input: Omit<ProcessRecord, 'ownerId'>): Promise<ProcessRecord>;
  getProcess(ownerId: string, processId: string): Promise<ProcessRecord | null>;
  findProcessByIdempotency(ownerId: string, key: string): Promise<ProcessRecord | null>;
  listProcesses(ownerId: string, workspaceId: string): Promise<ProcessRecord[]>;
  updateProcess(
    ownerId: string,
    processId: string,
    patch: Partial<Omit<ProcessRecord, 'id' | 'ownerId' | 'workspaceId' | 'createdAt'>>,
  ): Promise<ProcessRecord | null>;
  createArtifact(
    ownerId: string,
    input: Omit<ArtifactRecord, 'ownerId' | 'createdAt' | 'updatedAt'> & {
      createdAt: string;
      updatedAt: string;
    },
  ): Promise<ArtifactRecord>;
  getArtifact(ownerId: string, artifactId: string): Promise<ArtifactRecord | null>;
  listArtifacts(ownerId: string, workspaceId: string): Promise<ArtifactRecord[]>;
  appendAudit(
    ownerId: string,
    input: Omit<AuditRecord, 'ownerId' | 'id' | 'createdAt'>,
  ): Promise<AuditRecord>;
  listAudit(ownerId: string, workspaceId: string, limit?: number): Promise<AuditRecord[]>;
}
