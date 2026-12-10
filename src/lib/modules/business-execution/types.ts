import type { OperationPermission } from '@/lib/modules/business-operations';

export const EXECUTION_STATUSES = [
  'draft',
  'awaiting_approval',
  'approved',
  'queued',
  'running',
  'partially_completed',
  'completed',
  'failed',
  'cancelled',
  'verification_required',
] as const;
export type ExecutionStatus = (typeof EXECUTION_STATUSES)[number];

export const EXECUTION_STEP_STATUSES = [
  'pending',
  'blocked',
  'awaiting_approval',
  'ready',
  'running',
  'completed',
  'failed',
  'cancelled',
  'skipped',
  'verification_required',
] as const;
export type ExecutionStepStatus = (typeof EXECUTION_STEP_STATUSES)[number];

export const VERIFICATION_STATUSES = [
  'verified',
  'unverified',
  'failed',
  'not_applicable',
] as const;
export type VerificationStatus = (typeof VERIFICATION_STATUSES)[number];

export const EXECUTION_RISKS = ['low', 'medium', 'high', 'critical'] as const;
export type ExecutionRisk = (typeof EXECUTION_RISKS)[number];

export const EXECUTION_ATTEMPT_STATUSES = [
  'running',
  'completed',
  'failed',
  'interrupted',
] as const;
export type ExecutionAttemptStatus = (typeof EXECUTION_ATTEMPT_STATUSES)[number];

export const COMPENSATION_STATUSES = [
  'not_supported',
  'available',
  'completed',
  'failed',
  'manual_recovery',
] as const;
export type CompensationStatus = (typeof COMPENSATION_STATUSES)[number];

export const EXECUTION_SOURCE_TYPES = [
  'organisation',
  'project',
  'opportunity',
  'workflow',
  'sop',
  'support_ticket',
  'report',
  'business_plan',
  'growth_campaign',
  'growth_experiment',
] as const;
export type ExecutionSourceType = (typeof EXECUTION_SOURCE_TYPES)[number];

export interface BusinessExecutionRecord {
  id: string;
  ownerId: string;
  organisationId: string;
  objective: string;
  summary: string;
  sourceType: ExecutionSourceType | null;
  sourceId: string | null;
  status: ExecutionStatus;
  risk: ExecutionRisk;
  approvalRequired: boolean;
  approvalPlanId: string | null;
  jobId: string | null;
  conversationId: string | null;
  cancelRequested: boolean;
  idempotencyKey: string | null;
  failureCode: string | null;
  failureDetail: string | null;
  createdAt: string;
  updatedAt: string;
  startedAt: string | null;
  completedAt: string | null;
  cancelledAt: string | null;
}

export interface BusinessExecutionStepRecord {
  id: string;
  ownerId: string;
  executionId: string;
  sequence: number;
  capabilityId: string;
  title: string;
  description: string;
  input: Record<string, unknown>;
  status: ExecutionStepStatus;
  risk: ExecutionRisk;
  approvalRequired: boolean;
  changesExternalState: boolean;
  retrySafe: boolean;
  attemptCount: number;
  maxAttempts: number;
  idempotencyKey: string;
  approvalTaskId: string | null;
  approvalId: string | null;
  startedAt: string | null;
  completedAt: string | null;
  failedAt: string | null;
  result: unknown;
  errorCode: string | null;
  errorDetail: string | null;
  verificationStatus: VerificationStatus;
  compensationStatus: CompensationStatus;
  createdAt: string;
  updatedAt: string;
}

export interface ExecutionVerificationRecord {
  id: string;
  ownerId: string;
  executionId: string;
  stepId: string;
  status: VerificationStatus;
  method: string;
  expected: Record<string, unknown>;
  observed: Record<string, unknown>;
  sourceService: string;
  evidenceRef: string | null;
  detail: string;
  checkedAt: string;
}

export interface ExecutionAttemptRecord {
  id: string;
  ownerId: string;
  executionId: string;
  stepId: string;
  attemptNumber: number;
  status: ExecutionAttemptStatus;
  startedAt: string;
  finishedAt: string | null;
  workerId: string | null;
  jobId: string | null;
  result: unknown;
  errorCode: string | null;
  errorDetail: string | null;
  idempotencyKey: string;
}

export interface ExecutionEventRecord {
  id: string;
  ownerId: string;
  executionId: string;
  eventType: string;
  detail: Record<string, unknown>;
  createdAt: string;
}

export interface ExecutionSettingsRecord {
  ownerId: string;
  organisationId: string;
  enabledCapabilities: string[];
  updatedAt: string;
}

export interface ExecutionDetail {
  execution: BusinessExecutionRecord;
  steps: BusinessExecutionStepRecord[];
  verifications: ExecutionVerificationRecord[];
  attempts: ExecutionAttemptRecord[];
  events: ExecutionEventRecord[];
  settings: ExecutionSettingsRecord;
}

export interface ExecutionSummary extends BusinessExecutionRecord {
  stepCount: number;
  completedStepCount: number;
  verifiedStepCount: number;
  failedStepCount: number;
}

export interface ExecutionListFilters {
  organisationId?: string | null;
  status?: ExecutionStatus | null;
  limit?: number;
}

export interface CreateExecutionStepInput {
  capabilityId: string;
  title?: string;
  input: Record<string, unknown>;
}

export interface CreateExecutionInput {
  organisationId: string;
  objective: string;
  sourceType?: ExecutionSourceType | null;
  sourceId?: string | null;
  conversationId?: string | null;
  steps?: CreateExecutionStepInput[];
}

export interface ExecutionStatusSummary {
  storage: { state: 'ready' | 'error'; detail: string };
  executions: number;
  awaitingApproval: number;
  active: number;
  completed: number;
  verified: number;
  failed: number;
  enabledCapabilities: number;
  jobsWorker: string;
  detail: string;
}

export interface ExecutionOverview {
  organisations: Array<{ id: string; name: string; currency: string }>;
  executions: ExecutionSummary[];
  settingsByOrganisation: Record<string, ExecutionSettingsRecord>;
  actionAvailability: ActionAvailability[];
  status: ExecutionStatusSummary;
}

export interface ActionAvailability {
  capabilityId: string;
  name: string;
  description: string;
  permission: OperationPermission;
  risk: ExecutionRisk;
  approvalRequired: boolean;
  changesExternalState: boolean;
  retrySafe: boolean;
  supportsCompensation: boolean;
  verificationStrategy: string;
  enabled: boolean;
  runnable: boolean;
  reason: string | null;
}

export interface ExecutionRunResult {
  execution: BusinessExecutionRecord;
  status: ExecutionStatus;
  retryableFailure: boolean;
  detail: string;
  externalState: 'not_attempted' | 'unknown' | 'confirmed';
}

export interface BusinessExecutionRepository {
  describe(ownerId: string): Promise<{ state: 'ready' | 'error'; detail: string }>;
  list(ownerId: string, filters?: ExecutionListFilters): Promise<ExecutionSummary[]>;
  get(ownerId: string, id: string): Promise<ExecutionDetail | null>;
  getByApprovalPlan(ownerId: string, planId: string): Promise<BusinessExecutionRecord | null>;
  create(
    ownerId: string,
    execution: BusinessExecutionRecord,
    steps: BusinessExecutionStepRecord[],
  ): Promise<ExecutionDetail>;
  updateExecution(
    ownerId: string,
    id: string,
    patch: Partial<BusinessExecutionRecord>,
  ): Promise<BusinessExecutionRecord | null>;
  updateStep(
    ownerId: string,
    stepId: string,
    patch: Partial<BusinessExecutionStepRecord>,
  ): Promise<BusinessExecutionStepRecord | null>;
  createVerification(
    ownerId: string,
    verification: ExecutionVerificationRecord,
  ): Promise<ExecutionVerificationRecord>;
  createAttempt(ownerId: string, attempt: ExecutionAttemptRecord): Promise<ExecutionAttemptRecord>;
  updateAttempt(
    ownerId: string,
    attemptId: string,
    patch: Partial<ExecutionAttemptRecord>,
  ): Promise<ExecutionAttemptRecord | null>;
  appendEvent(ownerId: string, event: ExecutionEventRecord): Promise<ExecutionEventRecord>;
  getSettings(ownerId: string, organisationId: string): Promise<ExecutionSettingsRecord>;
  updateSettings(
    ownerId: string,
    organisationId: string,
    enabledCapabilities: string[],
  ): Promise<ExecutionSettingsRecord>;
}
