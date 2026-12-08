export const REQUEST_KINDS = [
  'question',
  'explanation',
  'research',
  'planning',
  'creative',
  'coding',
  'document_generation',
  'data_analysis',
  'business_operations',
  'shopping',
  'project_update',
  'multi_step',
  'external_action',
] as const;

export type RequestKind = (typeof REQUEST_KINDS)[number];

export const RISK_LEVELS = ['low', 'medium', 'high', 'critical'] as const;
export type RiskLevel = (typeof RISK_LEVELS)[number];

export const TASK_KINDS = [
  'analysis',
  'research',
  'draft',
  'review',
  'action',
  'approval',
  'verification',
  'other',
] as const;
export type TaskKind = (typeof TASK_KINDS)[number];

export const TASK_COMPLEXITIES = ['small', 'medium', 'large'] as const;
export type TaskComplexity = (typeof TASK_COMPLEXITIES)[number];

export const PLAN_STATUSES = [
  'draft',
  'validating',
  'awaiting_approval',
  'approved',
  'ready',
  'running',
  'blocked',
  'completed',
  'failed',
  'cancelled',
  'rejected',
  'expired',
] as const;
export type PlanStatus = (typeof PLAN_STATUSES)[number];

export const TASK_STATUSES = [
  'pending',
  'ready',
  'awaiting_approval',
  'running',
  'blocked',
  'completed',
  'failed',
  'cancelled',
  'skipped',
] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const APPROVAL_STATUSES = [
  'pending',
  'approved',
  'rejected',
  'expired',
  'consumed',
  'invalidated',
] as const;
export type ApprovalStatus = (typeof APPROVAL_STATUSES)[number];

export const APPROVAL_SCOPES = ['plan', 'task'] as const;
export type ApprovalScope = (typeof APPROVAL_SCOPES)[number];

export const EXECUTION_SUPPORT = ['none', 'internal', 'adapter'] as const;
export type ExecutionSupport = (typeof EXECUTION_SUPPORT)[number];

export const APPROVAL_POLICIES = ['none', 'plan', 'task'] as const;
export type ApprovalPolicy = (typeof APPROVAL_POLICIES)[number];

export interface RequestUnderstanding {
  kind: RequestKind;
  confidence: number;
  intendedOutcome: string;
  requiresPlan: boolean;
  requirements: string[];
  constraints: string[];
  expectedDeliverables: string[];
  suggestedCapabilities: string[];
  missingInformation: string[];
  clarificationQuestion: string | null;
  risks: string[];
  externalDependencies: string[];
  approvalRequirements: string[];
  risk: RiskLevel;
  rationale: string;
}

export interface PlanningContextSummary {
  conversationId: string | null;
  conversationMessageCount: number;
  memoryCount: number;
  documentCount: number;
  conflictCount: number;
  sources: string[];
  boundedChars: number;
}

export interface GeneratedTask {
  key: string;
  title: string;
  description: string;
  dependsOn: string[];
  capabilities: string[];
  inputs: string[];
  expectedOutputs: string[];
  preconditions: string[];
  risk: RiskLevel;
  approvalRequired: boolean;
  optional: boolean;
  conditional: string | null;
  estimatedComplexity: TaskComplexity;
}

export interface GeneratedPlan {
  intendedOutcome: string;
  summary: string;
  tasks: GeneratedTask[];
}

export interface PlanRecord {
  id: string;
  ownerId: string;
  conversationId: string | null;
  sourceMessageId: string | null;
  originalRequest: string;
  intendedOutcome: string;
  summary: string;
  status: PlanStatus;
  risk: RiskLevel;
  requiresApproval: boolean;
  provider: string | null;
  model: string | null;
  plannerVersion: string;
  executionSupport: 'none' | 'adapter';
  correlationId: string;
  idempotencyKey: string | null;
  approvedAt: string | null;
  cancelledAt: string | null;
  completedAt: string | null;
  expiresAt: string | null;
  lastErrorCode: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PlanTask {
  id: string;
  planId: string;
  ownerId: string;
  sequence: number;
  key: string;
  title: string;
  description: string;
  kind: TaskKind;
  status: TaskStatus;
  capabilities: string[];
  inputs: string[];
  expectedOutputs: string[];
  preconditions: string[];
  dependencies: string[];
  risk: RiskLevel;
  approvalRequired: boolean;
  optional: boolean;
  conditional: string | null;
  estimatedComplexity: TaskComplexity;
  attemptCount: number;
  maxAttempts: number;
  startedAt: string | null;
  completedAt: string | null;
  failedAt: string | null;
  blockerCode: string | null;
  blockerDetail: string | null;
  failureCode: string | null;
  failureDetail: string | null;
  result: unknown;
  idempotencyKey: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PlanApproval {
  id: string;
  ownerId: string;
  planId: string;
  taskId: string | null;
  scope: ApprovalScope;
  action: string;
  payloadHash: string;
  status: ApprovalStatus;
  requestedAt: string;
  decidedAt: string | null;
  expiresAt: string | null;
  consumedAt: string | null;
  reason: string | null;
}

export interface PlanEvent {
  id: string;
  ownerId: string;
  planId: string;
  taskId: string | null;
  topic: string;
  payload: Record<string, unknown>;
  correlationId: string;
  createdAt: string;
}

export interface PlanSummary extends PlanRecord {
  taskCount: number;
  completedTaskCount: number;
  blockedTaskCount: number;
  pendingApprovalCount: number;
}

export interface PlanDetail extends PlanSummary {
  understanding: RequestUnderstanding;
  context: PlanningContextSummary;
  tasks: PlanTask[];
  approvals: PlanApproval[];
  events: PlanEvent[];
}

export interface PlanListResult {
  items: PlanSummary[];
  total: number;
}

export interface PlanningStorageStatus {
  state: 'ready' | 'unavailable' | 'error';
  detail: string;
  planCount: number;
  taskCount: number;
}

export type PlanningBlockCode =
  | 'provider_unconfigured'
  | 'provider_unverified'
  | 'provider_unavailable'
  | 'invalid_plan'
  | 'context_conflict'
  | 'task_limit'
  | 'storage_unavailable';

export interface PlanningBlocked {
  code: PlanningBlockCode;
  detail: string;
}

export interface PlanningResult {
  requiresPlan: boolean;
  understanding: RequestUnderstanding;
  plan: PlanDetail | null;
  clarification: string | null;
  planningBlocked: PlanningBlocked | null;
  providerState: string;
}

export interface CreatePlanServiceInput {
  request: string;
  conversationId?: string | null;
  sourceMessageId?: string | null;
  idempotencyKey?: string | null;
  replanOf?: string | null;
}

export interface PlanningStatus {
  storage: PlanningStorageStatus;
  providerState: string;
  providerUsable: boolean;
  registeredCapabilities: number;
  pendingApprovals: number;
  activePlans: number;
  blockedTasks: number;
  recentFailures: number;
  executionSupport: 'none' | 'adapter';
  detail: string;
}

export interface CreateTaskRecordInput {
  id: string;
  key: string;
  sequence: number;
  title: string;
  description: string;
  kind: TaskKind;
  status: TaskStatus;
  capabilities: string[];
  inputs: string[];
  expectedOutputs: string[];
  preconditions: string[];
  dependsOnTaskIds: string[];
  risk: RiskLevel;
  approvalRequired: boolean;
  optional: boolean;
  conditional: string | null;
  estimatedComplexity: TaskComplexity;
  blockerCode?: string | null;
  blockerDetail?: string | null;
}

export interface CreateApprovalRecordInput {
  id: string;
  taskId: string | null;
  scope: ApprovalScope;
  action: string;
  payloadHash: string;
  status: ApprovalStatus;
  requestedAt: string;
  expiresAt: string | null;
}

export interface CreatePlanRecordInput {
  id: string;
  conversationId: string | null;
  sourceMessageId: string | null;
  originalRequest: string;
  intendedOutcome: string;
  summary: string;
  status: PlanStatus;
  risk: RiskLevel;
  requiresApproval: boolean;
  provider: string | null;
  model: string | null;
  plannerVersion: string;
  executionSupport: 'none' | 'adapter';
  correlationId: string;
  idempotencyKey: string | null;
  understanding: RequestUnderstanding;
  context: PlanningContextSummary;
  tasks: CreateTaskRecordInput[];
  approvals: CreateApprovalRecordInput[];
}

export interface ListPlansOptions {
  conversationId?: string | null;
  status?: PlanStatus | null;
  limit?: number;
}

export interface UpdatePlanStatusPatch {
  approvedAt?: string | null;
  cancelledAt?: string | null;
  completedAt?: string | null;
  lastErrorCode?: string | null;
}

export interface UpdateTaskRecordInput {
  description?: string;
  optional?: boolean;
  status?: TaskStatus;
  blockerCode?: string | null;
  blockerDetail?: string | null;
  failureCode?: string | null;
  failureDetail?: string | null;
  result?: unknown;
  idempotencyKey?: string | null;
  startedAt?: string | null;
  completedAt?: string | null;
  failedAt?: string | null;
  attemptCount?: number;
  maxAttempts?: number;
}

export interface UpdateApprovalRecordInput {
  status?: ApprovalStatus;
  decidedAt?: string | null;
  consumedAt?: string | null;
  reason?: string | null;
}

export interface AppendPlanEventInput {
  planId: string;
  taskId?: string | null;
  topic: string;
  payload?: Record<string, unknown>;
  correlationId: string;
}

export interface PlanRepository {
  describe(): Promise<PlanningStorageStatus>;
  create(ownerId: string, input: CreatePlanRecordInput): Promise<PlanDetail>;
  get(ownerId: string, planId: string): Promise<PlanDetail | null>;
  list(ownerId: string, options?: ListPlansOptions): Promise<PlanListResult>;
  findByIdempotency(ownerId: string, idempotencyKey: string): Promise<PlanDetail | null>;
  updatePlanStatus(
    ownerId: string,
    planId: string,
    status: PlanStatus,
    patch?: UpdatePlanStatusPatch,
  ): Promise<PlanRecord | null>;
  updateTask(
    ownerId: string,
    planId: string,
    taskId: string,
    input: UpdateTaskRecordInput,
  ): Promise<PlanTask | null>;
  createApproval(
    ownerId: string,
    planId: string,
    input: CreateApprovalRecordInput,
  ): Promise<PlanApproval>;
  getApproval(ownerId: string, planId: string, approvalId: string): Promise<PlanApproval | null>;
  updateApproval(
    ownerId: string,
    planId: string,
    approvalId: string,
    input: UpdateApprovalRecordInput,
  ): Promise<PlanApproval | null>;
  appendEvent(ownerId: string, input: AppendPlanEventInput): Promise<PlanEvent>;
  reconcileInterrupted(ownerId: string, olderThan: string): Promise<number>;
}
