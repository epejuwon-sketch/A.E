export const PREVIEW_STATES = [
  'unavailable',
  'queued',
  'building',
  'starting',
  'running',
  'healthy',
  'unhealthy',
  'stopping',
  'stopped',
  'expired',
  'failed',
  'blocked',
] as const;
export type PreviewState = (typeof PREVIEW_STATES)[number];

export const PREVIEW_HEALTH_STATES = [
  'pending',
  'healthy',
  'degraded',
  'unhealthy',
  'unavailable',
] as const;
export type PreviewHealthState = (typeof PREVIEW_HEALTH_STATES)[number];

export type PreviewBuildState = 'not_required' | 'succeeded' | 'failed' | 'blocked';
export type PreviewVerificationState = 'passed' | 'failed' | 'unavailable';

export interface PreviewResourceLimits {
  memoryMb: number;
  cpuLimit: number;
  pidsLimit: number;
  diskMb: number;
  ttlMinutes: number;
  startupTimeoutMs: number;
  healthTimeoutMs: number;
}

export interface PreviewBuildResult {
  state: PreviewBuildState;
  commandId: string | null;
  processId: string | null;
  outputDir: string;
  exitCode: number | null;
  detail: string;
  completedAt: string | null;
}

export interface PreviewIssue {
  kind: 'build' | 'runtime' | 'health' | 'browser' | 'asset' | 'console' | 'policy';
  message: string;
  source: string | null;
  evidence: string | null;
  suggestedAction: string;
}

export interface PreviewViewportResult {
  name: 'iphone-xr' | 'android-phone' | 'ipad' | 'desktop' | 'landscape';
  width: number;
  height: number;
  httpStatus: number | null;
  title: string | null;
  blank: boolean;
  consoleErrors: string[];
  pageErrors: string[];
  failedRequests: string[];
  screenshotPath: string | null;
  screenshotHash: string | null;
}

export interface PreviewVerificationReport {
  previewId: string;
  projectName: string;
  buildStatus: PreviewBuildState;
  runtimeStatus: PreviewState;
  healthStatus: PreviewHealthState;
  browserStatus: PreviewVerificationState;
  pageTitle: string | null;
  httpStatus: number | null;
  javascriptErrors: string[];
  failedAssets: string[];
  screenshots: Array<{ viewport: string; path: string; hash: string }>;
  testedViewports: PreviewViewportResult[];
  timestamp: string;
  limitations: string[];
  issues: PreviewIssue[];
}

export interface PreviewRecord {
  id: string;
  ownerId: string;
  workspaceId: string;
  projectIdentifier: string;
  taskId: string | null;
  planId: string | null;
  providerId: string;
  runtimeIdentifier: string | null;
  internalPort: number | null;
  publicRoute: string | null;
  accessPolicy: { ownerOnly: true; tokenRequired: true; methods: ['GET', 'HEAD'] };
  state: PreviewState;
  healthStatus: PreviewHealthState;
  build: PreviewBuildResult;
  verification: PreviewVerificationReport | null;
  resourceLimits: PreviewResourceLimits;
  failureReason: string | null;
  idempotencyKey: string | null;
  correlationId: string;
  createdAt: string;
  updatedAt: string;
  lastActivityAt: string;
  startedAt: string | null;
  stoppedAt: string | null;
  expiresAt: string;
  cleanedAt: string | null;
}

export interface PreviewAccessRecord {
  tokenHash: string;
  previewId: string;
  ownerId: string;
  createdAt: string;
  expiresAt: string;
  revokedAt: string | null;
}

export interface PreviewHealthCheck {
  id: string;
  previewId: string;
  ownerId: string;
  checkedAt: string;
  state: PreviewHealthState;
  httpStatus: number | null;
  latencyMs: number | null;
  detail: string;
}

export interface PreviewRuntime {
  previewId: string;
  runtimeIdentifier: string;
  internalPort: number;
  socketPath: string;
  publicRoute: string | null;
  workspaceRoot: string;
  outputDir: string;
  limits: PreviewResourceLimits;
  serviceSocketPath?: string | null;
}

export interface PreviewProviderStatus {
  state: 'ready' | 'blocked' | 'unavailable';
  provider: string;
  detail: string;
  capabilities: string[];
}

export interface PreviewProviderCreateInput {
  previewId: string;
  ownerId: string;
  workspaceId: string;
  workspaceRoot: string;
  outputDir: string;
  limits: PreviewResourceLimits;
  serviceSocketPath?: string | null;
}

export interface PreviewProviderHealth {
  state: PreviewHealthState;
  httpStatus: number | null;
  latencyMs: number | null;
  detail: string;
}

export interface PreviewProvider {
  readonly id: string;
  status(): Promise<PreviewProviderStatus>;
  create(input: PreviewProviderCreateInput): Promise<PreviewRuntime>;
  inspect(runtime: PreviewRuntime): Promise<{ running: boolean; detail: string }>;
  start(runtime: PreviewRuntime): Promise<PreviewRuntime>;
  stop(runtime: PreviewRuntime): Promise<void>;
  restart(runtime: PreviewRuntime): Promise<PreviewRuntime>;
  health(runtime: PreviewRuntime): Promise<PreviewProviderHealth>;
  logs(runtime: PreviewRuntime, limit?: number): Promise<string>;
  expire(runtime: PreviewRuntime): Promise<void>;
  destroy(runtime: PreviewRuntime): Promise<void>;
}

export interface PreviewCreateInput {
  workspaceId: string;
  taskId?: string | null;
  planId?: string | null;
  idempotencyKey?: string | null;
  outputDir?: string | null;
  expiresMinutes?: number | null;
  build?: boolean;
  allowDuplicate?: boolean;
  serviceId?: string | null;
  serviceSocketPath?: string | null;
}

export interface PreviewCreateResult {
  preview: PreviewRecord;
  previewUrl: string;
  token: string;
}

export interface PreviewRepository {
  createPreview(input: PreviewRecord): Promise<PreviewRecord>;
  getPreview(ownerId: string, previewId: string): Promise<PreviewRecord | null>;
  findByIdempotency(ownerId: string, key: string): Promise<PreviewRecord | null>;
  findActiveForWorkspace(
    ownerId: string,
    workspaceId: string,
    taskId?: string | null,
  ): Promise<PreviewRecord | null>;
  listPreviews(
    ownerId: string,
    options?: { workspaceId?: string | null; state?: PreviewState | null; limit?: number },
  ): Promise<{ items: PreviewRecord[]; total: number }>;
  listAllActive(limit?: number): Promise<PreviewRecord[]>;
  updatePreview(
    ownerId: string,
    previewId: string,
    patch: Partial<
      Omit<PreviewRecord, 'id' | 'ownerId' | 'workspaceId' | 'createdAt' | 'accessPolicy'>
    >,
  ): Promise<PreviewRecord | null>;
  createAccess(input: PreviewAccessRecord): Promise<void>;
  findAccess(tokenHash: string): Promise<PreviewAccessRecord | null>;
  revokeAccess(previewId: string, at: string): Promise<void>;
  revokeAccessToken(tokenHash: string, at: string): Promise<void>;
  addHealthCheck(input: PreviewHealthCheck): Promise<void>;
  listHealthChecks(
    ownerId: string,
    previewId: string,
    limit?: number,
  ): Promise<PreviewHealthCheck[]>;
  saveVerification(
    ownerId: string,
    input: {
      id: string;
      previewId: string;
      status: PreviewVerificationState;
      report: PreviewVerificationReport;
      screenshotPath: string | null;
      screenshotHash: string | null;
      createdAt: string;
    },
  ): Promise<void>;
  latestVerification(
    ownerId: string,
    previewId: string,
  ): Promise<{
    status: PreviewVerificationState;
    report: PreviewVerificationReport;
    screenshotPath: string | null;
    screenshotHash: string | null;
    createdAt: string;
  } | null>;
}
