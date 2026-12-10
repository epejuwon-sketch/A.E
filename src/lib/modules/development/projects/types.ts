export const SERVICE_TYPES = ['frontend', 'backend', 'worker'] as const;
export type ServiceType = (typeof SERVICE_TYPES)[number];

export const SERVICE_STATES = [
  'created',
  'starting',
  'running',
  'healthy',
  'unhealthy',
  'stopping',
  'stopped',
  'failed',
  'blocked',
  'expired',
] as const;
export type ServiceState = (typeof SERVICE_STATES)[number];

export const SERVICE_HEALTH_STATES = [
  'pending',
  'healthy',
  'degraded',
  'unhealthy',
  'unavailable',
] as const;
export type ServiceHealthState = (typeof SERVICE_HEALTH_STATES)[number];

export const DATABASE_ENGINES = ['sqlite', 'postgres'] as const;
export type DatabaseEngine = (typeof DATABASE_ENGINES)[number];

export const DATABASE_STATES = ['created', 'ready', 'stopped', 'failed', 'blocked'] as const;
export type DatabaseState = (typeof DATABASE_STATES)[number];

export const TEST_STATUSES = ['passed', 'failed', 'blocked', 'unavailable'] as const;
export type TestStatus = (typeof TEST_STATUSES)[number];

export const DEBUG_STATUSES = [
  'observed',
  'analysed',
  'repair_proposed',
  'repaired',
  'dismissed',
] as const;
export type DebugStatus = (typeof DEBUG_STATUSES)[number];

export interface ProjectProfileRecord {
  workspaceId: string;
  ownerId: string;
  frameworkId: string | null;
  frameworkVersion: string | null;
  packageManager: 'npm';
  inspection: Record<string, unknown>;
  templateId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DependencyInstallRecord {
  id: string;
  ownerId: string;
  workspaceId: string;
  status: 'planned' | 'blocked' | 'running' | 'completed' | 'failed' | 'cancelled';
  packageManager: 'npm';
  registry: string;
  projectPath: string;
  plan: Record<string, unknown>;
  processId: string | null;
  lockfileHash: string | null;
  stdout: string;
  stderr: string;
  errorCode: string | null;
  errorDetail: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ServiceResourceLimits {
  memoryMb: number;
  cpuLimit: number;
  pidsLimit: number;
}

export interface ServiceRecord {
  id: string;
  ownerId: string;
  workspaceId: string;
  name: string;
  serviceType: ServiceType;
  frameworkId: string;
  projectPath: string;
  startCommandId: string;
  socketPath: string | null;
  internalPort: number | null;
  state: ServiceState;
  healthStatus: ServiceHealthState;
  runtimeIdentifier: string | null;
  resourceLimits: ServiceResourceLimits;
  dependencies: string[];
  failureReason: string | null;
  createdAt: string;
  updatedAt: string;
  lastActivityAt: string;
  startedAt: string | null;
  stoppedAt: string | null;
  expiresAt: string;
}

export interface ServiceHealthRecord {
  id: string;
  ownerId: string;
  serviceId: string;
  checkedAt: string;
  state: ServiceHealthState;
  httpStatus: number | null;
  latencyMs: number | null;
  detail: string;
}

export interface WorkspaceDatabaseRecord {
  id: string;
  ownerId: string;
  workspaceId: string;
  engine: DatabaseEngine;
  state: DatabaseState;
  relativePath: string | null;
  credentialRef: string | null;
  connectionKind: 'file' | 'tcp';
  createdAt: string;
  updatedAt: string;
}

export interface TestRunRecord {
  id: string;
  ownerId: string;
  workspaceId: string;
  processId: string | null;
  commandId: string;
  frameworkId: string | null;
  status: TestStatus;
  exitCode: number | null;
  passedCount: number | null;
  failedCount: number | null;
  skippedCount: number | null;
  durationMs: number | null;
  output: string;
  createdAt: string;
}

export interface DebugReportRecord {
  id: string;
  ownerId: string;
  workspaceId: string;
  serviceId: string | null;
  source: string;
  category: string;
  severity: 'info' | 'warning' | 'error' | 'critical';
  summary: string;
  evidence: Record<string, unknown>;
  analysis: Record<string, unknown>;
  status: DebugStatus;
  createdAt: string;
  updatedAt: string;
}

export interface ServiceCreateInput {
  workspaceId: string;
  name: string;
  serviceType: ServiceType;
  frameworkId: string;
  projectPath?: string;
  startCommandId?: string;
  dependencies?: string[];
}
