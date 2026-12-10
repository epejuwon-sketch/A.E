import type { ZodType } from 'zod';

export const JOB_STATUSES = [
  'pending',
  'queued',
  'running',
  'completed',
  'failed',
  'cancelled',
  'paused',
  'retry_waiting',
  'expired',
  'awaiting_approval',
  'blocked',
] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];

export const JOB_APPROVAL_STATUSES = [
  'not_required',
  'pending',
  'approved',
  'rejected',
  'expired',
  'consumed',
] as const;
export type JobApprovalStatus = (typeof JOB_APPROVAL_STATUSES)[number];

export const JOB_NOTIFY_ON = ['always', 'failure', 'never'] as const;
export type JobNotifyOn = (typeof JOB_NOTIFY_ON)[number];

export const JOB_IMPLEMENTATION_STATES = [
  'implemented',
  'contract_only',
  'not_implemented',
] as const;
export type JobImplementationState = (typeof JOB_IMPLEMENTATION_STATES)[number];

export const SCHEDULE_KINDS = ['once', 'hourly', 'daily', 'weekly', 'monthly', 'interval'] as const;
export type ScheduleKind = (typeof SCHEDULE_KINDS)[number];

export const MISSED_POLICIES = ['skip', 'run_once', 'fail'] as const;
export type MissedPolicy = (typeof MISSED_POLICIES)[number];

export const SCHEDULE_STATUSES = ['active', 'paused', 'cancelled', 'completed', 'error'] as const;
export type ScheduleStatus = (typeof SCHEDULE_STATUSES)[number];

export const SCHEDULE_RUN_STATUSES = [
  'queued',
  'missed',
  'skipped',
  'failed',
  'completed',
] as const;
export type ScheduleRunStatus = (typeof SCHEDULE_RUN_STATUSES)[number];

export interface RegisteredJobType {
  id: string;
  name: string;
  description: string;
  implementationState: JobImplementationState;
  runnable: boolean;
  reason: string | null;
  approvalPolicy: 'none' | 'required';
  requiredPermissions: readonly string[];
  defaultTimeoutMs: number;
  defaultMaxRetries: number;
  notifyOnComplete: boolean;
  capabilityIds: readonly string[];
  payloadSchema: ZodType<Record<string, unknown>>;
}

export interface JobRecord {
  id: string;
  ownerId: string;
  jobType: string;
  title: string;
  description: string;
  payload: Record<string, unknown>;
  status: JobStatus;
  priority: number;
  scheduledFor: string;
  availableAt: string;
  expiresAt: string | null;
  startedAt: string | null;
  completedAt: string | null;
  failedAt: string | null;
  cancelledAt: string | null;
  pausedAt: string | null;
  pausedFromStatus: JobStatus | null;
  attemptCount: number;
  maxRetries: number;
  timeoutMs: number;
  lastErrorCode: string | null;
  lastErrorDetail: string | null;
  resultSummary: string | null;
  result: unknown;
  conversationId: string | null;
  projectId: string | null;
  requiredPermissions: string[];
  dependsOn: string[];
  approvalRequired: boolean;
  approvalStatus: JobApprovalStatus;
  approvalHash: string | null;
  approvalRequestedAt: string | null;
  approvalDecidedAt: string | null;
  approvalExpiresAt: string | null;
  approvalReason: string | null;
  idempotencyKey: string | null;
  scheduleId: string | null;
  notifyOn: JobNotifyOn;
  leaseExpiresAt: string | null;
  workerId: string | null;
  cancelRequested: boolean;
  deadLettered: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface JobEvent {
  id: string;
  ownerId: string;
  jobId: string;
  eventType: string;
  detail: Record<string, unknown>;
  createdAt: string;
}

export interface JobOutboxEvent {
  eventId: string;
  topic: string;
  source: string;
  occurredAt: string;
  payload: Record<string, unknown>;
  status: string;
  attemptCount: number;
  deliveredAt: string | null;
  lastError: string | null;
}

export interface JobDetail extends JobRecord {
  events: JobEvent[];
  waterflow: JobOutboxEvent[];
  schedule: JobSchedule | null;
}

export interface JobListFilters {
  status?: JobStatus | null;
  jobType?: string | null;
  query?: string;
  limit?: number;
  offset?: number;
}

export interface JobListResult {
  items: JobRecord[];
  total: number;
  offset: number;
  limit: number;
  counts: Partial<Record<JobStatus, number>>;
}

export interface CreateJobInput {
  jobType: string;
  title?: string;
  description?: string;
  payload: Record<string, unknown>;
  scheduledFor?: string;
  availableAt?: string;
  expiresAt?: string | null;
  priority?: number;
  maxRetries?: number;
  timeoutMs?: number;
  conversationId?: string | null;
  projectId?: string | null;
  approvalRequired?: boolean;
  dependsOn?: string[];
  idempotencyKey?: string | null;
  scheduleId?: string | null;
  notifyOn?: JobNotifyOn;
}

export interface JobUpdatePatch {
  status?: JobStatus;
  priority?: number;
  availableAt?: string;
  expiresAt?: string | null;
  startedAt?: string | null;
  completedAt?: string | null;
  failedAt?: string | null;
  cancelledAt?: string | null;
  pausedAt?: string | null;
  pausedFromStatus?: JobStatus | null;
  attemptCount?: number;
  lastErrorCode?: string | null;
  lastErrorDetail?: string | null;
  resultSummary?: string | null;
  result?: unknown;
  approvalStatus?: JobApprovalStatus;
  approvalHash?: string | null;
  approvalRequestedAt?: string | null;
  approvalDecidedAt?: string | null;
  approvalExpiresAt?: string | null;
  approvalReason?: string | null;
  leaseExpiresAt?: string | null;
  workerId?: string | null;
  cancelRequested?: boolean;
  deadLettered?: boolean;
}

export interface JobEventInput {
  eventType: string;
  detail?: Record<string, unknown>;
}

export interface JobOutboxInput {
  topic: string;
  source?: string;
  payload: Record<string, unknown>;
}

export interface JobSchedule {
  id: string;
  ownerId: string;
  jobType: string;
  title: string;
  description: string;
  payload: Record<string, unknown>;
  scheduleKind: ScheduleKind;
  intervalMinutes: number | null;
  timeOfDay: string | null;
  dayOfWeek: number | null;
  dayOfMonth: number | null;
  timezone: string;
  startAt: string;
  endAt: string | null;
  nextRunAt: string | null;
  lastRunAt: string | null;
  status: ScheduleStatus;
  missedPolicy: MissedPolicy;
  priority: number;
  maxRetries: number;
  timeoutMs: number;
  approvalRequired: boolean;
  notifyOn: JobNotifyOn;
  lastErrorCode: string | null;
  lastErrorDetail: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface JobScheduleRun {
  id: string;
  ownerId: string;
  scheduleId: string;
  scheduledFor: string;
  status: ScheduleRunStatus;
  jobId: string | null;
  detail: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface JobScheduleDetail extends JobSchedule {
  runs: JobScheduleRun[];
  nextExecution: string | null;
}

export interface CreateScheduleInput {
  jobType: string;
  title: string;
  description?: string;
  payload: Record<string, unknown>;
  scheduleKind: ScheduleKind;
  intervalMinutes?: number | null;
  timeOfDay?: string | null;
  dayOfWeek?: number | null;
  dayOfMonth?: number | null;
  timezone?: string | null;
  startAt?: string;
  endAt?: string | null;
  missedPolicy?: MissedPolicy;
  priority?: number;
  maxRetries?: number;
  timeoutMs?: number;
  approvalRequired?: boolean;
  notifyOn?: JobNotifyOn;
}

export interface ScheduleListResult {
  items: JobSchedule[];
  total: number;
}

export interface JobWorkerState {
  state: 'disabled' | 'running' | 'stopping' | 'error';
  workerId: string | null;
  lastTickAt: string | null;
  lastError: string | null;
  processedCount: number;
  startedAt: string | null;
  updatedAt: string;
}

export interface JobSystemStatus {
  storage: {
    state: 'ready' | 'error';
    detail: string;
    jobs: number;
    due: number;
    running: number;
    failed: number;
    awaitingApproval: number;
  };
  worker: JobWorkerState;
  schedules: {
    total: number;
    active: number;
    due: number;
    paused: number;
  };
  waterflow: {
    pending: number;
    deadLettered: number;
    delivered: number;
  };
  notifications: {
    unread: number;
    pendingBrowser: number;
  };
  registeredTypes: RegisteredJobTypeSummary[];
  detail: string;
}

export interface RegisteredJobTypeSummary {
  id: string;
  name: string;
  description: string;
  implementationState: JobImplementationState;
  runnable: boolean;
  reason: string | null;
  approvalPolicy: 'none' | 'required';
  capabilityIds: readonly string[];
  requiredPermissions: readonly string[];
  defaultTimeoutMs: number;
  defaultMaxRetries: number;
}

export interface JobExecutionResult {
  status: 'completed' | 'failed' | 'blocked';
  summary: string;
  output?: unknown;
  errorCode?: string;
  retryable?: boolean;
  externalState?: 'not_attempted' | 'unknown' | 'confirmed';
}

export interface JobHandlerContext {
  ownerId: string;
  job: JobRecord;
  signal: AbortSignal;
  reportProgress: (summary: string, detail?: Record<string, unknown>) => Promise<void>;
}

export interface JobHandler {
  jobType: string;
  execute(context: JobHandlerContext): Promise<JobExecutionResult>;
}

export interface JobTickResult {
  recovered: number;
  schedulesProcessed: number;
  jobsQueued: number;
  jobsExecuted: number;
  jobsCompleted: number;
  jobsFailed: number;
  jobsRetried: number;
  notificationsCreated: number;
  waterflowDelivered: number;
  waterflowFailed: number;
  missedSchedules: number;
  errors: string[];
  startedAt: string;
  finishedAt: string;
}
