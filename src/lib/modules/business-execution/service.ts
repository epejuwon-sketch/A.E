import { createHash, randomUUID } from 'node:crypto';

import { getBusinessIntelligenceService } from '@/lib/modules/business-intelligence';
import type { BusinessIntelligenceService } from '@/lib/modules/business-intelligence/service';
import { getBusinessOperationsService } from '@/lib/modules/business-operations';
import type { BusinessOperationsService } from '@/lib/modules/business-operations/service';
import type { CreateJobInput, JobRecord } from '@/lib/modules/jobs/types';
import { getPlanRepository, getPlanningService } from '@/lib/modules/planning';
import {
  approvalIsExpired,
  assertApprovalPayload,
  taskApprovalHash,
} from '@/lib/modules/planning/approval';
import type {
  CreatePlanRecordInput,
  PlanDetail,
  PlanRepository,
  PlanningService,
} from '@/lib/modules/planning';
import { getResearchService } from '@/lib/modules/research';
import type { ResearchService } from '@/lib/modules/research/service';
import { getVigilService } from '@/lib/modules/vigil';
import type { VigilService } from '@/lib/modules/vigil';
import { waterflow } from '@/lib/modules/waterflow/bus';
import type { WaterflowBus } from '@/lib/modules/waterflow/bus';
import {
  createEnvelope,
  WATERFLOW_TOPICS,
  type WaterflowTopic,
} from '@/lib/modules/waterflow/events';
import {
  AuthorizationError,
  ConflictError,
  NotFoundError,
  ValidationError,
} from '@/lib/platform/errors';
import { logger } from '@/lib/platform/logger';

import { createBusinessActionAdapters, actionFailure, verificationRecord } from './adapters';
import type {
  BusinessActionAdapter,
  BusinessActionContext,
  BusinessActionExecution,
} from './adapters';
import {
  BUSINESS_ACTION_DEFINITIONS,
  getActionDefinition,
  inferActionSteps,
  type BusinessActionDefinition,
} from './catalog';
import { getBusinessExecutionRepository } from './repository';
import type { BusinessExecutionRepository } from './types';
import type {
  ActionAvailability,
  BusinessExecutionRecord,
  BusinessExecutionStepRecord,
  CreateExecutionInput,
  CreateExecutionStepInput,
  ExecutionDetail,
  ExecutionListFilters,
  ExecutionOverview,
  ExecutionRisk,
  ExecutionRunResult,
  ExecutionSettingsRecord,
  ExecutionStatus,
  ExecutionStatusSummary,
  ExecutionSummary,
} from './types';

export interface ExecutionView extends ExecutionDetail {
  approvalPlan: PlanDetail | null;
}
export interface StartExecutionResult {
  execution: ExecutionView;
  jobId: string | null;
  deduplicated: boolean;
}
export interface ExecutionRunOptions {
  jobId?: string | null;
  workerId?: string | null;
  signal?: AbortSignal;
  reportProgress?: (detail: string, data?: Record<string, unknown>) => Promise<void>;
}

export interface BusinessExecutionService {
  status(ownerId: string): Promise<ExecutionStatusSummary>;
  overview(ownerId: string, organisationId?: string | null): Promise<ExecutionOverview>;
  list(ownerId: string, filters?: ExecutionListFilters): Promise<ExecutionSummary[]>;
  get(ownerId: string, id: string): Promise<ExecutionView | null>;
  createExecution(ownerId: string, input: CreateExecutionInput): Promise<ExecutionView>;
  startExecution(
    ownerId: string,
    id: string,
    options?: { idempotencyKey?: string | null },
  ): Promise<StartExecutionResult>;
  cancelExecution(ownerId: string, id: string): Promise<ExecutionView>;
  retryStep(ownerId: string, id: string, stepId: string): Promise<ExecutionView>;
  compensateStep(ownerId: string, id: string, stepId: string): Promise<ExecutionView>;
  decideApproval(
    ownerId: string,
    planId: string,
    approvalId: string,
    decision: 'approved' | 'rejected',
  ): Promise<ExecutionView>;
  updateSettings(
    ownerId: string,
    organisationId: string,
    enabledCapabilities: string[],
  ): Promise<ExecutionSettingsRecord>;
  contextFor(ownerId: string, query: string): Promise<string>;
  auditDenial(
    ownerId: string,
    input: { route: string; requestId: string; status: number },
  ): Promise<void>;
  runExecution(
    ownerId: string,
    id: string,
    options?: ExecutionRunOptions,
  ): Promise<ExecutionRunResult>;
}

export interface BusinessExecutionServiceOptions {
  repository?: BusinessExecutionRepository;
  operations?: Pick<
    BusinessOperationsService,
    | 'overview'
    | 'listOrganisations'
    | 'assertPermission'
    | 'createProject'
    | 'getProject'
    | 'updateProjectTask'
    | 'updateContact'
    | 'addInteraction'
    | 'createSupportTicket'
    | 'updateSupportTicket'
    | 'createSop'
    | 'updateSop'
    | 'createWorkflow'
    | 'generateReport'
    | 'authoriseInvoiceDispatch'
    | 'applyCreditNote'
    | 'applyBudgetRevision'
    | 'verifyFinancialEntry'
    | 'getInvoice'
    | 'getCreditNote'
    | 'getBudgetRevision'
    | 'getFinancialEntry'
  >;
  research?: Pick<ResearchService, 'create' | 'get'>;
  business?: Pick<BusinessIntelligenceService, 'overview' | 'createMonitor' | 'controlMonitor'>;
  planning?: Pick<PlanningService, 'decideTaskApproval' | 'getPlan'>;
  planningRepository?: PlanRepository;
  vigil?: Pick<VigilService, 'ingestEvent'>;
  bus?: WaterflowBus;
  queueJob?: (
    ownerId: string,
    input: CreateJobInput,
  ) => Promise<{ job: Pick<JobRecord, 'id' | 'status'>; deduplicated: boolean }>;
  adapters?: Map<string, BusinessActionAdapter>;
  now?: () => Date;
}

const MAX_STEPS = 10;
const APPROVAL_TTL_MS = 24 * 60 * 60_000;
const terminalStatuses: ExecutionStatus[] = [
  'completed',
  'cancelled',
  'failed',
  'partially_completed',
];
const iso = (value: Date) => value.toISOString();
const riskRank = (risk: ExecutionRisk) => ({ low: 0, medium: 1, high: 2, critical: 3 })[risk];
const highestRisk = (risks: readonly ExecutionRisk[]): ExecutionRisk =>
  risks.reduce<ExecutionRisk>(
    (highest, current) => (riskRank(current) > riskRank(highest) ? current : highest),
    'low',
  );
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
function redact(value: string): string {
  return value
    .replace(/\bAIza[0-9A-Za-z_-]{20,}\b/g, '[redacted]')
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]{12,}\b/gi, 'Bearer [redacted]')
    .slice(0, 2_000);
}
const publicFailure = (error: unknown) =>
  redact(error instanceof Error ? error.message : 'The execution action failed.');
function contextForAction(
  ownerId: string,
  execution: BusinessExecutionRecord,
  step: BusinessExecutionStepRecord,
): BusinessActionContext {
  return {
    ownerId,
    executionId: execution.id,
    stepId: step.id,
    organisationId: execution.organisationId,
    idempotencyKey: step.idempotencyKey,
    input: step.input,
    approvalId: step.approvalId,
  };
}

function makeStep(
  ownerId: string,
  executionId: string,
  sequence: number,
  definition: BusinessActionDefinition,
  input: CreateExecutionStepInput,
  at: string,
): BusinessExecutionStepRecord {
  const parsed = definition.inputSchema.safeParse(input.input);
  if (!parsed.success)
    throw new ValidationError(`The input for ${definition.capabilityId} is invalid.`, {
      issues: parsed.error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      })),
    });
  const id = randomUUID();
  return {
    id,
    ownerId,
    executionId,
    sequence,
    capabilityId: definition.capabilityId,
    title: (input.title?.trim() || definition.name).slice(0, 300),
    description: definition.description,
    input: parsed.data,
    status: 'pending',
    risk: definition.risk,
    approvalRequired: definition.approvalRequired,
    changesExternalState: definition.changesExternalState,
    retrySafe: definition.retrySafe,
    attemptCount: 0,
    maxAttempts: definition.retrySafe ? 2 : 1,
    idempotencyKey: `business-execution:${executionId}:step:${sequence}:${id}`,
    approvalTaskId: null,
    approvalId: null,
    startedAt: null,
    completedAt: null,
    failedAt: null,
    result: null,
    errorCode: null,
    errorDetail: null,
    verificationStatus: 'unverified',
    compensationStatus: definition.supportsCompensation ? 'manual_recovery' : 'not_supported',
    createdAt: at,
    updatedAt: at,
  };
}

export function createBusinessExecutionService(
  options: BusinessExecutionServiceOptions,
): BusinessExecutionService {
  const repository = options.repository ?? getBusinessExecutionRepository();
  if (!options.operations || !options.research || !options.business)
    throw new Error('Business execution requires operations, research and business services.');
  if (!options.planning || !options.planningRepository)
    throw new Error('Business execution requires the existing planning service and repository.');
  const operations = options.operations;
  const research = options.research;
  const business = options.business;
  const planning = options.planning;
  const planningRepository = options.planningRepository;
  const vigil = options.vigil ?? null;
  const bus = options.bus ?? null;
  const now = options.now ?? (() => new Date());
  const adapters =
    options.adapters ?? createBusinessActionAdapters({ operations, research, business });

  function publish(topic: WaterflowTopic, payload: Record<string, unknown>): void {
    if (bus) void bus.publish(createEnvelope(topic, 'business.execution', payload));
  }
  async function event(
    ownerId: string,
    executionId: string,
    eventType: string,
    detail: Record<string, unknown> = {},
  ): Promise<void> {
    await repository.appendEvent(ownerId, {
      id: randomUUID(),
      ownerId,
      executionId,
      eventType,
      detail,
      createdAt: iso(now()),
    });
  }
  async function audit(
    ownerId: string,
    execution: BusinessExecutionRecord,
    input: {
      category: 'job' | 'approval' | 'permission' | 'authorization';
      severity: 'info' | 'low' | 'medium' | 'high';
      outcome: 'success' | 'failure' | 'denied' | 'info';
      summary: string;
      capabilityId?: string | null;
      target?: string | null;
      approvalId?: string | null;
      attempt?: number | null;
      status?: string | null;
    },
  ): Promise<void> {
    if (!vigil) return;
    try {
      await vigil.ingestEvent(ownerId, {
        category: input.category,
        severity: input.severity,
        sourceModule: 'business-execution',
        actor: 'owner',
        resourceType: 'business_execution',
        resourceId: execution.id,
        outcome: input.outcome,
        correlationId: execution.id,
        summary: input.summary,
        evidence: {
          organisationId: execution.organisationId,
          capabilityId: input.capabilityId ?? null,
          target: input.target ?? null,
          approvalId: input.approvalId ?? null,
          attempt: input.attempt ?? null,
          status: input.status ?? null,
        },
        eventType: 'business.execution.audit',
      });
    } catch (error) {
      logger.warn('business_execution.audit_failed', { executionId: execution.id, error });
    }
  }
  async function organisationOrThrow(ownerId: string, organisationId: string) {
    const organisations = await operations.listOrganisations(ownerId);
    const organisation = organisations.find((entry) => entry.id === organisationId);
    if (!organisation) throw new NotFoundError('Business organisation not found.');
    return organisation;
  }
  function availability(settings: ExecutionSettingsRecord): ActionAvailability[] {
    return BUSINESS_ACTION_DEFINITIONS.map((definition) => {
      const enabled = settings.enabledCapabilities.includes(definition.capabilityId);
      return {
        capabilityId: definition.capabilityId,
        name: definition.name,
        description: definition.description,
        permission: definition.permission,
        risk: definition.risk,
        approvalRequired: definition.approvalRequired,
        changesExternalState: definition.changesExternalState,
        retrySafe: definition.retrySafe,
        supportsCompensation: definition.supportsCompensation,
        verificationStrategy: definition.verificationStrategy,
        enabled,
        runnable: enabled,
        reason: enabled ? null : 'Enable this action in execution controls before starting.',
      };
    });
  }
  async function assertSource(
    ownerId: string,
    organisationId: string,
    sourceType: CreateExecutionInput['sourceType'],
    sourceId: string | null,
  ): Promise<void> {
    if (!sourceType || !sourceId) return;
    if (sourceType === 'organisation') {
      if (sourceId !== organisationId)
        throw new AuthorizationError('The execution source belongs to another organisation.');
      return;
    }
    if (sourceType === 'business_plan') {
      if (!(await planning.getPlan(ownerId, sourceId)))
        throw new NotFoundError('The source business plan was not found.');
      return;
    }
    if (sourceType === 'growth_campaign' || sourceType === 'growth_experiment') {
      const { getGrowthOperationsService } = await import('@/lib/modules/growth-operations');
      const growth = getGrowthOperationsService();
      const overview = await growth.overview(ownerId, organisationId);
      const exists =
        sourceType === 'growth_campaign'
          ? overview.campaigns.some((entry) => entry.id === sourceId)
          : overview.experiments.some((entry) => entry.id === sourceId);
      if (!exists) throw new NotFoundError('The growth source was not found in this organisation.');
      return;
    }
    const overview = await operations.overview(ownerId, organisationId);
    const exists =
      sourceType === 'project'
        ? overview.projects.some((entry) => entry.id === sourceId)
        : sourceType === 'opportunity'
          ? overview.opportunities.some((entry) => entry.id === sourceId)
          : sourceType === 'workflow'
            ? overview.workflows.some((entry) => entry.id === sourceId)
            : sourceType === 'sop'
              ? overview.sops.some((entry) => entry.id === sourceId)
              : sourceType === 'support_ticket'
                ? overview.supportTickets.some((entry) => entry.id === sourceId)
                : sourceType === 'report'
                  ? overview.reports.some((entry) => entry.id === sourceId)
                  : false;
    if (!exists)
      throw new NotFoundError('The execution source was not found in this organisation.');
  }
  async function view(ownerId: string, id: string): Promise<ExecutionView | null> {
    const detail = await repository.get(ownerId, id);
    if (!detail) return null;
    const approvalPlan = detail.execution.approvalPlanId
      ? await planningRepository.get(ownerId, detail.execution.approvalPlanId)
      : null;
    return { ...detail, approvalPlan };
  }
  async function requireView(ownerId: string, id: string): Promise<ExecutionView> {
    const detail = await view(ownerId, id);
    if (!detail) throw new NotFoundError('Business execution not found.');
    return detail;
  }
  async function assertEnabledAndPermitted(
    ownerId: string,
    execution: BusinessExecutionRecord,
    steps: BusinessExecutionStepRecord[],
    settings: ExecutionSettingsRecord,
  ): Promise<void> {
    const disabled = [
      ...new Set(
        steps
          .filter((step) => !settings.enabledCapabilities.includes(step.capabilityId))
          .map((step) => step.capabilityId),
      ),
    ];
    if (disabled.length > 0)
      throw new ConflictError(`Enable these capabilities before starting: ${disabled.join(', ')}.`);
    for (const step of steps) {
      const definition = getActionDefinition(step.capabilityId);
      if (!definition)
        throw new ConflictError(`The capability ${step.capabilityId} is unavailable.`);
      await operations.assertPermission(
        ownerId,
        execution.organisationId,
        typeof step.input.departmentId === 'string' ? step.input.departmentId : null,
        definition.permission,
      );
    }
  }

  async function validateApprovals(
    ownerId: string,
    execution: BusinessExecutionRecord,
    steps: BusinessExecutionStepRecord[],
    consume: boolean,
  ): Promise<void> {
    if (!execution.approvalPlanId) {
      if (steps.some((step) => step.approvalRequired))
        throw new ConflictError('This execution is missing its approval plan.');
      return;
    }
    const plan = await planningRepository.get(ownerId, execution.approvalPlanId);
    if (!plan) throw new ConflictError('The execution approval plan is unavailable.');
    for (const step of steps.filter((entry) => entry.approvalRequired)) {
      const approval = plan.approvals.find((entry) => entry.id === step.approvalId);
      const task = plan.tasks.find((entry) => entry.id === step.approvalTaskId);
      if (!approval || !task)
        throw new ConflictError('An approval-required step is missing its approval record.');
      if (approval.status !== 'approved')
        throw new ConflictError('An approval-required action does not have a valid approval.');
      if (approvalIsExpired(approval, now())) {
        await planningRepository.updateApproval(ownerId, plan.id, approval.id, {
          status: 'expired',
          decidedAt: iso(now()),
        });
        throw new ConflictError('An approval has expired. A fresh approval is required.');
      }
      assertApprovalPayload(approval, taskApprovalHash(task));
      if (consume)
        await planningRepository.updateApproval(ownerId, plan.id, approval.id, {
          status: 'consumed',
          consumedAt: iso(now()),
          decidedAt: iso(now()),
          reason: 'Consumed before execution to prevent replay.',
        });
    }
  }

  function finishStatus(
    steps: BusinessExecutionStepRecord[],
    cancelRequested: boolean,
  ): ExecutionStatus {
    if (cancelRequested) return 'cancelled';
    if (steps.some((step) => step.status === 'running')) return 'running';
    if (steps.some((step) => step.status === 'awaiting_approval')) return 'awaiting_approval';
    const completed = steps.filter((step) => step.status === 'completed');
    const failed = steps.filter((step) => ['failed', 'blocked'].includes(step.status));
    const verificationPending = steps.filter((step) => step.status === 'verification_required');
    if (steps.length > 0 && completed.length === steps.length)
      return steps.every((step) => ['verified', 'not_applicable'].includes(step.verificationStatus))
        ? 'completed'
        : 'verification_required';
    if (verificationPending.length > 0 && failed.length === 0) return 'verification_required';
    if (completed.length > 0 && failed.length > 0) return 'partially_completed';
    if (failed.length > 0) return 'failed';
    if (steps.some((step) => step.status === 'pending')) return 'approved';
    return 'failed';
  }

  async function refreshExecution(
    ownerId: string,
    execution: BusinessExecutionRecord,
    steps: BusinessExecutionStepRecord[],
  ): Promise<BusinessExecutionRecord> {
    const status = finishStatus(steps, execution.cancelRequested);
    const completed = steps.filter((step) => step.status === 'completed').length;
    const verified = steps.filter((step) =>
      ['verified', 'not_applicable'].includes(step.verificationStatus),
    ).length;
    const failed = steps.filter((step) => ['failed', 'blocked'].includes(step.status)).length;
    const at = iso(now());
    const updated = await repository.updateExecution(ownerId, execution.id, {
      status,
      summary: `${completed}/${steps.length} step(s) completed; ${verified} verified; ${failed} failed.`,
      ...(terminalStatuses.includes(status) || status === 'verification_required'
        ? { completedAt: at }
        : {}),
      ...(status === 'cancelled' ? { cancelledAt: at } : {}),
      ...(status === 'verification_required'
        ? {
            failureCode: 'verification_required',
            failureDetail: 'One or more actions ran but their intended outcome was not verified.',
          }
        : {}),
      ...(status === 'failed' || status === 'partially_completed'
        ? { failureCode: 'step_failed', failureDetail: 'One or more execution steps failed.' }
        : {}),
    });
    return updated ?? execution;
  }

  async function createApprovalPlan(
    ownerId: string,
    executionId: string,
    objective: string,
    steps: BusinessExecutionStepRecord[],
    definitions: Map<string, BusinessActionDefinition>,
    at: Date,
  ): Promise<PlanDetail> {
    const approvalSteps = steps.filter((step) => step.approvalRequired);
    if (approvalSteps.length === 0) throw new Error('No approval-required steps were provided.');
    const planId = randomUUID();
    const tasks = approvalSteps.map((step, index) => {
      const definition = definitions.get(step.capabilityId)!;
      const taskId = randomUUID();
      step.approvalTaskId = taskId;
      step.approvalId = randomUUID();
      step.status = 'awaiting_approval';
      return {
        id: taskId,
        key: `execution-step-${index + 1}`,
        sequence: index + 1,
        title: step.title,
        description: [
          definition.description,
          `Execution: ${executionId}`,
          `Action: ${definition.capabilityId}`,
          `Exact input hash: ${hash(step.input)}`,
          `Exact input: ${JSON.stringify(step.input).slice(0, 3_000)}`,
        ].join('\n'),
        kind: 'action' as const,
        status: 'awaiting_approval' as const,
        capabilities: [definition.capabilityId],
        inputs: [`execution:${executionId}`, `step:${step.id}`],
        expectedOutputs: [definition.verificationStrategy],
        preconditions: ['Owner permission', 'Enabled capability'],
        dependsOnTaskIds: [],
        risk: definition.risk,
        approvalRequired: true,
        optional: false,
        conditional: null,
        estimatedComplexity: 'small' as const,
      };
    });
    const approvals = tasks.map((task) => {
      const step = approvalSteps.find((entry) => entry.approvalTaskId === task.id)!;
      return {
        id: step.approvalId!,
        taskId: task.id,
        scope: 'task' as const,
        action: `business_execution.${step.capabilityId}`,
        payloadHash: taskApprovalHash({
          id: task.id,
          title: task.title,
          description: task.description,
          capabilities: task.capabilities,
          inputs: task.inputs,
          expectedOutputs: task.expectedOutputs,
          risk: task.risk,
        }),
        status: 'pending' as const,
        requestedAt: iso(at),
        expiresAt: new Date(at.getTime() + APPROVAL_TTL_MS).toISOString(),
      };
    });
    const risk = highestRisk(approvalSteps.map((step) => step.risk));
    const input: CreatePlanRecordInput = {
      id: planId,
      conversationId: null,
      sourceMessageId: null,
      originalRequest: objective,
      intendedOutcome: objective,
      summary:
        'Business execution approval plan. Tasks describe exact actions and inputs; approval is not execution.',
      status: 'awaiting_approval',
      risk,
      requiresApproval: true,
      provider: null,
      model: null,
      plannerVersion: 'business-execution-1',
      executionSupport: 'adapter',
      correlationId: `business-execution:${executionId}`,
      idempotencyKey: `business-execution-approval:${executionId}`,
      understanding: {
        kind: 'business_operations',
        confidence: 1,
        intendedOutcome: objective,
        requiresPlan: true,
        requirements: approvalSteps.map((step) => step.title),
        constraints: [
          'Approval binds to the exact action, input, target and risk.',
          'Any material change invalidates the approval.',
        ],
        expectedDeliverables: [],
        suggestedCapabilities: approvalSteps.map((step) => step.capabilityId),
        missingInformation: [],
        clarificationQuestion: null,
        risks: approvalSteps.map((step) => `${step.capabilityId} is ${step.risk} risk.`),
        externalDependencies: [],
        approvalRequirements: ['Explicit owner approval for each approval-required action.'],
        risk,
        rationale:
          'Created from an owner-entered execution request. The plan is not proof that any action ran.',
      },
      context: {
        conversationId: null,
        conversationMessageCount: 0,
        memoryCount: 0,
        documentCount: 0,
        conflictCount: 0,
        sources: ['business_execution'],
        boundedChars: objective.length,
      },
      tasks,
      approvals,
    };
    return planningRepository.create(ownerId, input);
  }

  async function createExecution(
    ownerId: string,
    input: CreateExecutionInput,
  ): Promise<ExecutionView> {
    await organisationOrThrow(ownerId, input.organisationId);
    const objective = input.objective.trim();
    if (objective.length < 3) throw new ValidationError('An execution objective is required.');
    if (objective.length > 4_000) throw new ValidationError('The execution objective is too long.');
    await assertSource(
      ownerId,
      input.organisationId,
      input.sourceType ?? null,
      input.sourceId ?? null,
    );
    const settings = await repository.getSettings(ownerId, input.organisationId);
    const requested = input.steps?.length ? input.steps : inferActionSteps(objective);
    if (requested.length === 0) throw new ValidationError('At least one action step is required.');
    if (requested.length > MAX_STEPS)
      throw new ValidationError(`An execution can contain at most ${MAX_STEPS} steps.`);
    const at = now();
    const executionId = randomUUID();
    const definitions = new Map<string, BusinessActionDefinition>();
    const steps: BusinessExecutionStepRecord[] = [];
    for (const [index, requestedStep] of requested.entries()) {
      const definition = getActionDefinition(requestedStep.capabilityId);
      if (!definition)
        throw new ValidationError(`The action ${requestedStep.capabilityId} is not available.`);
      definitions.set(definition.capabilityId, definition);
      await operations.assertPermission(
        ownerId,
        input.organisationId,
        typeof requestedStep.input.departmentId === 'string'
          ? requestedStep.input.departmentId
          : null,
        definition.permission,
      );
      steps.push(makeStep(ownerId, executionId, index + 1, definition, requestedStep, iso(at)));
    }
    const approvalRequired = steps.some((step) => step.approvalRequired);
    const approvalPlanId = approvalRequired
      ? (await createApprovalPlan(ownerId, executionId, objective, steps, definitions, at)).id
      : null;
    const disabled = [
      ...new Set(
        steps
          .filter((step) => !settings.enabledCapabilities.includes(step.capabilityId))
          .map((step) => step.capabilityId),
      ),
    ];
    const execution: BusinessExecutionRecord = {
      id: executionId,
      ownerId,
      organisationId: input.organisationId,
      objective,
      summary: disabled.length
        ? `Enable ${disabled.join(', ')} before starting.`
        : 'The execution plan is ready. Planning is not execution.',
      sourceType: input.sourceType ?? null,
      sourceId: input.sourceId ?? null,
      status: approvalRequired ? 'awaiting_approval' : 'approved',
      risk: highestRisk(steps.map((step) => step.risk)),
      approvalRequired,
      approvalPlanId,
      jobId: null,
      conversationId: input.conversationId ?? null,
      cancelRequested: false,
      idempotencyKey: `business-execution:${executionId}`,
      failureCode: null,
      failureDetail: null,
      createdAt: iso(at),
      updatedAt: iso(at),
      startedAt: null,
      completedAt: null,
      cancelledAt: null,
    };
    await repository.create(ownerId, execution, steps);
    await event(ownerId, executionId, 'execution.requested', {
      organisationId: input.organisationId,
      stepCount: steps.length,
    });
    await event(ownerId, executionId, 'execution.plan.created', {
      capabilities: steps.map((step) => step.capabilityId),
      risk: execution.risk,
      approvalRequired,
    });
    publish(WATERFLOW_TOPICS.executionRequested, {
      executionId,
      organisationId: input.organisationId,
      stepCount: steps.length,
    });
    publish(WATERFLOW_TOPICS.executionPlanCreated, {
      executionId,
      organisationId: input.organisationId,
      approvalRequired,
      risk: execution.risk,
    });
    if (approvalRequired) {
      publish(WATERFLOW_TOPICS.executionApprovalRequired, { executionId, planId: approvalPlanId });
      await event(ownerId, executionId, 'execution.approval.required', { planId: approvalPlanId });
    }
    await audit(ownerId, execution, {
      category: 'job',
      severity: 'low',
      outcome: 'info',
      summary: 'Business execution plan created. No action has run.',
      status: execution.status,
    });
    return (await view(ownerId, executionId))!;
  }
  async function startExecution(
    ownerId: string,
    id: string,
    startOptions: { idempotencyKey?: string | null } = {},
  ): Promise<StartExecutionResult> {
    const detail = await requireView(ownerId, id);
    if (['queued', 'running'].includes(detail.execution.status))
      return { execution: detail, jobId: detail.execution.jobId, deduplicated: true };
    if (detail.execution.status === 'awaiting_approval')
      throw new ConflictError('This execution is waiting for owner approval.');
    if (detail.execution.status !== 'approved' && detail.execution.status !== 'draft')
      throw new ConflictError(`This execution is ${detail.execution.status} and cannot start.`);
    const settings = await repository.getSettings(ownerId, detail.execution.organisationId);
    await assertEnabledAndPermitted(ownerId, detail.execution, detail.steps, settings);
    if (detail.execution.approvalRequired)
      await validateApprovals(ownerId, detail.execution, detail.steps, false);
    if (!options.queueJob)
      throw new ConflictError('The durable job queue is not available in this runtime.');
    const queued = await options.queueJob(ownerId, {
      jobType: 'business.execution.run',
      title: `Business execution: ${detail.execution.objective.slice(0, 100)}`,
      description:
        'Runs an approved business execution through installed action adapters and verifies every outcome.',
      payload: { executionId: detail.execution.id },
      priority: 40,
      maxRetries: 2,
      timeoutMs: 300_000,
      approvalRequired: false,
      notifyOn: 'failure',
      idempotencyKey:
        startOptions.idempotencyKey?.trim() ||
        `business-execution:${detail.execution.id}:run:${detail.execution.jobId ? 'retry' : '1'}`,
    });
    await repository.updateExecution(ownerId, id, {
      status: 'queued',
      jobId: queued.job.id,
      failureCode: null,
      failureDetail: null,
    });
    await event(ownerId, id, 'execution.queued', { jobId: queued.job.id });
    await audit(ownerId, detail.execution, {
      category: 'job',
      severity: 'low',
      outcome: 'info',
      summary: 'Business execution queued as a durable job.',
      status: 'queued',
    });
    return {
      execution: (await view(ownerId, id))!,
      jobId: queued.job.id,
      deduplicated: queued.deduplicated,
    };
  }

  async function cancelExecution(ownerId: string, id: string): Promise<ExecutionView> {
    const detail = await requireView(ownerId, id);
    if (terminalStatuses.includes(detail.execution.status))
      throw new ConflictError('This execution is already terminal.');
    const at = iso(now());
    if (detail.execution.status === 'running') {
      await repository.updateExecution(ownerId, id, { cancelRequested: true });
      await event(ownerId, id, 'execution.cancel_requested', {});
      publish(WATERFLOW_TOPICS.executionCancelled, { executionId: id, requested: true });
      return (await view(ownerId, id))!;
    }
    await repository.updateExecution(ownerId, id, {
      status: 'cancelled',
      cancelRequested: true,
      cancelledAt: at,
      completedAt: at,
      summary: 'The execution was cancelled before completion.',
    });
    for (const step of detail.steps) {
      if (!['completed', 'cancelled', 'skipped'].includes(step.status))
        await repository.updateStep(ownerId, step.id, { status: 'cancelled', failedAt: at });
    }
    await event(ownerId, id, 'execution.cancelled', {});
    publish(WATERFLOW_TOPICS.executionCancelled, { executionId: id });
    await audit(ownerId, detail.execution, {
      category: 'job',
      severity: 'low',
      outcome: 'info',
      summary: 'Business execution cancelled before completion.',
      status: 'cancelled',
    });
    return (await view(ownerId, id))!;
  }
  async function runExecution(
    ownerId: string,
    id: string,
    runOptions: ExecutionRunOptions = {},
  ): Promise<ExecutionRunResult> {
    let detail = await requireView(ownerId, id);
    if (terminalStatuses.includes(detail.execution.status))
      return {
        execution: detail.execution,
        status: detail.execution.status,
        retryableFailure: false,
        detail: `The execution is already ${detail.execution.status}.`,
        externalState: 'not_attempted',
      };
    if (detail.execution.status === 'awaiting_approval')
      throw new ConflictError('This execution is still awaiting approval.');
    if (detail.execution.status === 'draft')
      throw new ConflictError('Start the execution before running it.');
    if (runOptions.signal?.aborted) {
      const cancelled = await cancelExecution(ownerId, id);
      return {
        execution: cancelled.execution,
        status: 'cancelled',
        retryableFailure: false,
        detail: 'The execution was cancelled before any step started.',
        externalState: 'not_attempted',
      };
    }
    await repository.updateExecution(ownerId, id, {
      status: 'running',
      startedAt: detail.execution.startedAt ?? iso(now()),
    });
    publish(WATERFLOW_TOPICS.executionStarted, {
      executionId: id,
      organisationId: detail.execution.organisationId,
      jobId: runOptions.jobId ?? null,
    });
    await event(ownerId, id, 'execution.started', { jobId: runOptions.jobId ?? null });
    await runOptions.reportProgress?.('Execution started.', { executionId: id });
    let externalState: ExecutionRunResult['externalState'] = 'not_attempted';
    let retryableFailure = false;
    detail = await requireView(ownerId, id);

    for (const step of detail.steps) {
      if (runOptions.signal?.aborted) break;
      const current = (await repository.get(ownerId, id))?.execution;
      if (!current) throw new NotFoundError('Business execution not found.');
      if (current.cancelRequested) {
        if (!['completed', 'cancelled', 'skipped'].includes(step.status)) {
          await repository.updateStep(ownerId, step.id, {
            status: 'cancelled',
            failedAt: iso(now()),
          });
          await event(ownerId, id, 'execution.step.cancelled', { stepId: step.id });
        }
        continue;
      }
      if (['completed', 'skipped', 'cancelled'].includes(step.status)) continue;
      const definition = getActionDefinition(step.capabilityId);
      const adapter = adapters.get(step.capabilityId);
      if (!definition || !adapter) {
        await repository.updateStep(ownerId, step.id, {
          status: 'failed',
          failedAt: iso(now()),
          errorCode: 'capability_unavailable',
          errorDetail: 'No execution adapter is installed for this capability.',
          verificationStatus: 'not_applicable',
          compensationStatus: 'not_supported',
        });
        publish(WATERFLOW_TOPICS.executionStepFailed, {
          executionId: id,
          stepId: step.id,
          capabilityId: step.capabilityId,
          code: 'capability_unavailable',
        });
        continue;
      }
      if (step.status === 'verification_required' && step.result !== null) {
        const result: BusinessActionExecution = {
          status: 'completed',
          output: step.result,
          externalState: step.changesExternalState ? 'confirmed' : 'not_attempted',
          retryable: false,
          compensationAvailable: step.compensationStatus === 'available',
        };
        try {
          const verification = await adapter.verify(
            contextForAction(ownerId, current, step),
            result,
          );
          await repository.createVerification(
            ownerId,
            verificationRecord(ownerId, id, step.id, verification, iso(now())),
          );
          const ok = ['verified', 'not_applicable'].includes(verification.status);
          await repository.updateStep(ownerId, step.id, {
            status: ok ? 'completed' : 'verification_required',
            verificationStatus: verification.status,
            completedAt: ok ? iso(now()) : null,
            errorCode: ok ? null : 'verification_failed',
            errorDetail: ok ? null : verification.detail,
          });
          publish(WATERFLOW_TOPICS.executionVerificationCompleted, {
            executionId: id,
            stepId: step.id,
            status: verification.status,
          });
        } catch (error) {
          await repository.updateStep(ownerId, step.id, {
            status: 'verification_required',
            verificationStatus: 'failed',
            errorCode: 'verification_failed',
            errorDetail: publicFailure(error),
          });
        }
        continue;
      }
      if (step.status === 'running') {
        await repository.updateStep(ownerId, step.id, {
          status: 'failed',
          failedAt: iso(now()),
          errorCode: 'worker_interrupted',
          errorDetail:
            'The worker was interrupted while this step was running. The action was not repeated; manual recovery is required.',
          verificationStatus: 'unverified',
          compensationStatus: definition.supportsCompensation ? 'manual_recovery' : 'not_supported',
        });
        await event(ownerId, id, 'execution.recovery.required', {
          stepId: step.id,
          code: 'worker_interrupted',
        });
        publish(WATERFLOW_TOPICS.executionRecoveryRequired, {
          executionId: id,
          stepId: step.id,
          code: 'worker_interrupted',
        });
        await audit(ownerId, current, {
          category: 'job',
          severity: 'medium',
          outcome: 'failure',
          summary: 'A business execution step was interrupted and was not retried automatically.',
          capabilityId: step.capabilityId,
          target: step.id,
          status: 'worker_interrupted',
        });
        continue;
      }
      if (step.status === 'failed' && (!step.retrySafe || step.attemptCount >= step.maxAttempts))
        continue;
      const settings = await repository.getSettings(ownerId, current.organisationId);
      if (!settings.enabledCapabilities.includes(step.capabilityId)) {
        await repository.updateStep(ownerId, step.id, {
          status: 'failed',
          failedAt: iso(now()),
          errorCode: 'capability_disabled',
          errorDetail: 'The capability was disabled after the plan was created.',
          verificationStatus: 'not_applicable',
        });
        await audit(ownerId, current, {
          category: 'permission',
          severity: 'medium',
          outcome: 'denied',
          summary: 'Execution was denied because the capability was disabled.',
          capabilityId: step.capabilityId,
          target: step.id,
          status: 'capability_disabled',
        });
        continue;
      }
      try {
        await operations.assertPermission(
          ownerId,
          current.organisationId,
          typeof step.input.departmentId === 'string' ? step.input.departmentId : null,
          definition.permission,
        );
      } catch (error) {
        await repository.updateStep(ownerId, step.id, {
          status: 'failed',
          failedAt: iso(now()),
          errorCode: 'permission_revoked',
          errorDetail: publicFailure(error),
          verificationStatus: 'not_applicable',
        });
        publish(WATERFLOW_TOPICS.executionStepFailed, {
          executionId: id,
          stepId: step.id,
          capabilityId: step.capabilityId,
          code: 'permission_revoked',
        });
        await audit(ownerId, current, {
          category: 'authorization',
          severity: 'high',
          outcome: 'denied',
          summary: 'Execution was denied because the owner permission was revoked.',
          capabilityId: step.capabilityId,
          target: step.id,
          status: 'permission_revoked',
        });
        continue;
      }
      if (step.approvalRequired) {
        try {
          await validateApprovals(ownerId, current, [step], true);
        } catch (error) {
          await repository.updateStep(ownerId, step.id, {
            status: 'failed',
            failedAt: iso(now()),
            errorCode: 'approval_invalid',
            errorDetail: publicFailure(error),
            verificationStatus: 'not_applicable',
          });
          publish(WATERFLOW_TOPICS.executionStepFailed, {
            executionId: id,
            stepId: step.id,
            capabilityId: step.capabilityId,
            code: 'approval_invalid',
          });
          await audit(ownerId, current, {
            category: 'approval',
            severity: 'high',
            outcome: 'denied',
            summary: 'Execution was denied because its approval was missing, expired or changed.',
            capabilityId: step.capabilityId,
            target: step.id,
            approvalId: step.approvalId,
            status: 'approval_invalid',
          });
          continue;
        }
      }
      const attemptNumber = step.attemptCount + 1;
      const attemptId = randomUUID();
      await repository.createAttempt(ownerId, {
        id: attemptId,
        ownerId,
        executionId: id,
        stepId: step.id,
        attemptNumber,
        status: 'running',
        startedAt: iso(now()),
        finishedAt: null,
        workerId: runOptions.workerId ?? null,
        jobId: runOptions.jobId ?? null,
        result: null,
        errorCode: null,
        errorDetail: null,
        idempotencyKey: step.idempotencyKey,
      });
      const runningStep = await repository.updateStep(ownerId, step.id, {
        status: 'running',
        attemptCount: attemptNumber,
        startedAt: iso(now()),
        errorCode: null,
        errorDetail: null,
        verificationStatus: 'unverified',
      });
      if (!runningStep) throw new NotFoundError('Execution step not found.');
      await event(ownerId, id, 'execution.step.started', {
        stepId: step.id,
        capabilityId: step.capabilityId,
        attempt: attemptNumber,
      });
      await runOptions.reportProgress?.(`Running ${definition.name}.`, {
        stepId: step.id,
        attempt: attemptNumber,
      });
      let result: BusinessActionExecution;
      try {
        result = await adapter.execute(contextForAction(ownerId, current, runningStep));
      } catch (error) {
        result = actionFailure(error);
      }
      if (result.externalState !== 'not_attempted') externalState = result.externalState;
      if (result.status === 'completed') {
        let verificationStatus: 'verified' | 'unverified' | 'failed' | 'not_applicable' =
          'unverified';
        let verificationDetail = 'No verification result was recorded.';
        try {
          const verification = await adapter.verify(
            contextForAction(ownerId, current, runningStep),
            result,
          );
          verificationStatus = verification.status;
          verificationDetail = verification.detail;
          await repository.createVerification(
            ownerId,
            verificationRecord(ownerId, id, step.id, verification, iso(now())),
          );
        } catch (error) {
          verificationStatus = 'failed';
          verificationDetail = publicFailure(error);
        }
        const ok = ['verified', 'not_applicable'].includes(verificationStatus);
        await repository.updateStep(ownerId, step.id, {
          status: ok ? 'completed' : 'verification_required',
          result: result.output ?? null,
          completedAt: ok ? iso(now()) : null,
          failedAt: ok ? null : iso(now()),
          errorCode: ok ? null : 'verification_failed',
          errorDetail: ok ? null : verificationDetail,
          verificationStatus,
          compensationStatus: result.compensationAvailable
            ? 'available'
            : definition.supportsCompensation
              ? 'manual_recovery'
              : 'not_supported',
        });
        await repository.updateAttempt(ownerId, attemptId, {
          status: 'completed',
          finishedAt: iso(now()),
          result: result.output ?? null,
        });
        publish(
          ok
            ? WATERFLOW_TOPICS.executionStepCompleted
            : WATERFLOW_TOPICS.executionVerificationCompleted,
          {
            executionId: id,
            stepId: step.id,
            capabilityId: step.capabilityId,
            attempt: attemptNumber,
            verificationStatus,
          },
        );
        await event(
          ownerId,
          id,
          ok ? 'execution.step.completed' : 'execution.step.verification_failed',
          {
            stepId: step.id,
            capabilityId: step.capabilityId,
            attempt: attemptNumber,
            verificationStatus,
          },
        );
        await audit(ownerId, current, {
          category: 'job',
          severity: definition.risk === 'low' ? 'low' : 'medium',
          outcome: ok ? 'success' : 'failure',
          summary: ok
            ? `Execution step completed and verified: ${definition.name}.`
            : `Execution step ran but verification failed: ${definition.name}.`,
          capabilityId: step.capabilityId,
          target: step.id,
          attempt: attemptNumber,
          status: verificationStatus,
        });
      } else {
        const retryable = result.retryable && step.retrySafe && attemptNumber < step.maxAttempts;
        if (retryable) retryableFailure = true;
        await repository.updateStep(ownerId, step.id, {
          status: result.status === 'blocked' ? 'blocked' : 'failed',
          result: result.output ?? null,
          failedAt: iso(now()),
          errorCode: result.errorCode ?? 'action_failed',
          errorDetail: redact(result.detail ?? 'The action did not complete.'),
          verificationStatus: 'not_applicable',
          compensationStatus: 'not_supported',
        });
        await repository.updateAttempt(ownerId, attemptId, {
          status: 'failed',
          finishedAt: iso(now()),
          result: result.output ?? null,
          errorCode: result.errorCode ?? 'action_failed',
          errorDetail: redact(result.detail ?? 'The action did not complete.'),
        });
        publish(WATERFLOW_TOPICS.executionStepFailed, {
          executionId: id,
          stepId: step.id,
          capabilityId: step.capabilityId,
          attempt: attemptNumber,
          code: result.errorCode ?? 'action_failed',
          retryable,
        });
        await event(ownerId, id, 'execution.step.failed', {
          stepId: step.id,
          capabilityId: step.capabilityId,
          attempt: attemptNumber,
          code: result.errorCode ?? 'action_failed',
          retryable,
        });
        await audit(ownerId, current, {
          category: 'job',
          severity: 'medium',
          outcome: 'failure',
          summary: `Execution step failed: ${definition.name}.`,
          capabilityId: step.capabilityId,
          target: step.id,
          attempt: attemptNumber,
          status: result.errorCode ?? 'action_failed',
        });
      }
    }
    detail = await requireView(ownerId, id);
    const finalExecution = detail.execution.cancelRequested
      ? (await cancelExecution(ownerId, id)).execution
      : await refreshExecution(ownerId, detail.execution, detail.steps);
    const finalSteps = (await repository.get(ownerId, id))?.steps ?? detail.steps;
    if (finalExecution.status === 'completed') {
      publish(WATERFLOW_TOPICS.executionCompleted, {
        executionId: id,
        status: finalExecution.status,
        verified: finalSteps.every((step) =>
          ['verified', 'not_applicable'].includes(step.verificationStatus),
        ),
      });
      await event(ownerId, id, 'execution.completed', { status: finalExecution.status });
    } else if (finalExecution.status === 'cancelled') {
      publish(WATERFLOW_TOPICS.executionCancelled, { executionId: id });
      await event(ownerId, id, 'execution.cancelled', {});
    } else if (
      finalExecution.status === 'verification_required' ||
      finalExecution.status === 'partially_completed'
    ) {
      publish(WATERFLOW_TOPICS.executionRecoveryRequired, {
        executionId: id,
        status: finalExecution.status,
      });
      await event(ownerId, id, 'execution.recovery.required', { status: finalExecution.status });
    }
    await audit(ownerId, finalExecution, {
      category: 'job',
      severity: finalExecution.status === 'completed' ? 'low' : 'medium',
      outcome:
        finalExecution.status === 'completed'
          ? 'success'
          : finalExecution.status === 'cancelled'
            ? 'info'
            : 'failure',
      summary: `Business execution finished with status ${finalExecution.status}.`,
      status: finalExecution.status,
    });
    return {
      execution: finalExecution,
      status: finalExecution.status,
      retryableFailure,
      detail: finalExecution.summary,
      externalState,
    };
  }
  async function retryStep(ownerId: string, id: string, stepId: string): Promise<ExecutionView> {
    const detail = await requireView(ownerId, id);
    const step = detail.steps.find((entry) => entry.id === stepId);
    if (!step) throw new NotFoundError('Execution step not found.');
    const definition = getActionDefinition(step.capabilityId);
    const adapter = adapters.get(step.capabilityId);
    if (!definition || !adapter) throw new ConflictError('This capability is unavailable.');
    if (step.status === 'verification_required' && step.result !== null) {
      const result: BusinessActionExecution = {
        status: 'completed',
        output: step.result,
        externalState: step.changesExternalState ? 'confirmed' : 'not_attempted',
        retryable: false,
        compensationAvailable: step.compensationStatus === 'available',
      };
      try {
        const verification = await adapter.verify(
          contextForAction(ownerId, detail.execution, step),
          result,
        );
        await repository.createVerification(
          ownerId,
          verificationRecord(ownerId, id, step.id, verification, iso(now())),
        );
        const ok = ['verified', 'not_applicable'].includes(verification.status);
        await repository.updateStep(ownerId, step.id, {
          status: ok ? 'completed' : 'verification_required',
          verificationStatus: verification.status,
          completedAt: ok ? iso(now()) : null,
          errorCode: ok ? null : 'verification_failed',
          errorDetail: ok ? null : verification.detail,
        });
        const refreshed = await repository.get(ownerId, id);
        if (refreshed) await refreshExecution(ownerId, refreshed.execution, refreshed.steps);
        publish(WATERFLOW_TOPICS.executionVerificationCompleted, {
          executionId: id,
          stepId,
          status: verification.status,
        });
        return (await view(ownerId, id))!;
      } catch (error) {
        throw new ConflictError(publicFailure(error));
      }
    }
    if (step.status !== 'failed')
      throw new ConflictError('Only a failed or verification-required step can be retried.');
    if (!step.retrySafe)
      throw new ConflictError(
        'This action is not safe to retry automatically because it may already have created a record.',
      );
    if (step.attemptCount >= step.maxAttempts)
      throw new ConflictError('This step has reached its bounded retry limit.');
    if (!options.queueJob)
      throw new ConflictError('The durable job queue is not available in this runtime.');
    await repository.updateStep(ownerId, step.id, {
      status: 'pending',
      errorCode: null,
      errorDetail: null,
      failedAt: null,
    });
    await repository.updateExecution(ownerId, id, {
      status: 'approved',
      failureCode: null,
      failureDetail: null,
      completedAt: null,
    });
    await event(ownerId, id, 'execution.step.retry_requested', {
      stepId,
      attempt: step.attemptCount + 1,
    });
    const queued = await options.queueJob(ownerId, {
      jobType: 'business.execution.run',
      title: `Business execution retry: ${detail.execution.objective.slice(0, 90)}`,
      description: 'Retries one safe failed step and re-verifies the outcome.',
      payload: { executionId: id },
      priority: 40,
      maxRetries: 1,
      timeoutMs: 300_000,
      approvalRequired: false,
      idempotencyKey: `business-execution:${id}:step-retry:${stepId}:${step.attemptCount}`,
      notifyOn: 'failure',
    });
    await repository.updateExecution(ownerId, id, { status: 'queued', jobId: queued.job.id });
    return (await view(ownerId, id))!;
  }

  async function compensateStep(
    ownerId: string,
    id: string,
    stepId: string,
  ): Promise<ExecutionView> {
    const detail = await requireView(ownerId, id);
    const step = detail.steps.find((entry) => entry.id === stepId);
    if (!step) throw new NotFoundError('Execution step not found.');
    if (
      !['completed', 'verification_required', 'partially_completed'].includes(
        detail.execution.status,
      )
    )
      throw new ConflictError('Compensation is only available after the execution has stopped.');
    if (!['completed', 'verification_required'].includes(step.status))
      throw new ConflictError('Only a completed step can be compensated.');
    if (step.compensationStatus !== 'available')
      throw new ConflictError('This step has no verified compensation path.');
    const adapter = adapters.get(step.capabilityId);
    if (!adapter?.compensate) throw new ConflictError('This step does not support compensation.');
    const result: BusinessActionExecution = {
      status: 'completed',
      output: step.result,
      externalState: step.changesExternalState ? 'confirmed' : 'not_attempted',
      retryable: false,
      compensationAvailable: true,
    };
    const compensation = await adapter.compensate(
      contextForAction(ownerId, detail.execution, step),
      result,
    );
    await repository.updateStep(ownerId, step.id, { compensationStatus: compensation.status });
    await event(ownerId, id, 'execution.step.compensated', {
      stepId,
      status: compensation.status,
      detail: compensation.detail,
    });
    await audit(ownerId, detail.execution, {
      category: 'job',
      severity: compensation.status === 'completed' ? 'low' : 'medium',
      outcome: compensation.status === 'completed' ? 'success' : 'failure',
      summary: `Compensation ${compensation.status}: ${compensation.detail}`,
      capabilityId: step.capabilityId,
      target: step.id,
      status: compensation.status,
    });
    return (await view(ownerId, id))!;
  }

  async function decideApproval(
    ownerId: string,
    planId: string,
    approvalId: string,
    decision: 'approved' | 'rejected',
  ): Promise<ExecutionView> {
    const execution = await repository.getByApprovalPlan(ownerId, planId);
    if (!execution) throw new NotFoundError('Execution approval plan not found.');
    const plan = await planning.decideTaskApproval(ownerId, planId, approvalId, decision);
    const detail = await repository.get(ownerId, execution.id);
    if (!detail) throw new NotFoundError('Business execution not found.');
    const rejected = plan.approvals.some((approval) => approval.status === 'rejected');
    const allApproved =
      plan.approvals.length > 0 &&
      plan.approvals.every((approval) => approval.status === 'approved');
    for (const step of detail.steps) {
      if (!step.approvalRequired) continue;
      const approval = plan.approvals.find((entry) => entry.id === step.approvalId);
      await repository.updateStep(ownerId, step.id, {
        status:
          rejected && approval?.status === 'rejected'
            ? 'cancelled'
            : allApproved
              ? 'pending'
              : 'awaiting_approval',
      });
    }
    const status: ExecutionStatus = rejected
      ? 'cancelled'
      : allApproved
        ? 'approved'
        : 'awaiting_approval';
    await repository.updateExecution(ownerId, execution.id, {
      status,
      ...(rejected
        ? {
            cancelledAt: iso(now()),
            completedAt: iso(now()),
            failureCode: 'approval_rejected',
            failureDetail: 'The owner rejected an approval-required action.',
          }
        : {}),
    });
    if (status === 'approved') {
      publish(WATERFLOW_TOPICS.executionApprovalGranted, {
        executionId: execution.id,
        planId,
        approvalId,
      });
      await event(ownerId, execution.id, 'execution.approval.granted', { approvalId });
    }
    await audit(ownerId, execution, {
      category: 'approval',
      severity: decision === 'approved' ? 'low' : 'medium',
      outcome: decision === 'approved' ? 'success' : 'denied',
      summary: `Owner ${decision} a business execution approval.`,
      approvalId,
      status,
    });
    return (await view(ownerId, execution.id))!;
  }

  async function auditDenial(
    ownerId: string,
    input: { route: string; requestId: string; status: number },
  ): Promise<void> {
    if (!vigil) return;
    await vigil.ingestEvent(ownerId, {
      category: input.status === 429 ? 'rate_limit' : 'api_security',
      severity: input.status === 429 ? 'high' : 'medium',
      sourceModule: 'business-execution',
      actor: 'owner',
      resourceType: 'api_route',
      resourceId: input.route,
      outcome: 'denied',
      correlationId: input.requestId,
      summary: `Business execution API request to ${input.route} was denied with HTTP ${input.status}.`,
      evidence: { route: input.route, status: input.status },
      eventType: 'business.execution.api.denied',
    });
  }

  async function status(ownerId: string): Promise<ExecutionStatusSummary> {
    const storage = await repository.describe(ownerId);
    const worker = process.env.A_E_JOBS_WORKER === 'off' ? 'disabled' : 'configured';
    if (storage.state !== 'ready')
      return {
        storage,
        executions: 0,
        awaitingApproval: 0,
        active: 0,
        completed: 0,
        verified: 0,
        failed: 0,
        enabledCapabilities: 0,
        jobsWorker: worker,
        detail: storage.detail,
      };
    const executions = await repository.list(ownerId, { limit: 100 });
    const organisations = await operations.listOrganisations(ownerId);
    let enabledCapabilities = 0;
    for (const organisation of organisations)
      enabledCapabilities += (await repository.getSettings(ownerId, organisation.id))
        .enabledCapabilities.length;
    return {
      storage,
      executions: executions.length,
      awaitingApproval: executions.filter((entry) => entry.status === 'awaiting_approval').length,
      active: executions.filter((entry) => ['queued', 'running', 'approved'].includes(entry.status))
        .length,
      completed: executions.filter((entry) => entry.status === 'completed').length,
      verified: executions.filter(
        (entry) =>
          entry.status === 'completed' &&
          entry.stepCount > 0 &&
          entry.verifiedStepCount === entry.stepCount,
      ).length,
      failed: executions.filter((entry) =>
        ['failed', 'partially_completed', 'verification_required'].includes(entry.status),
      ).length,
      enabledCapabilities,
      jobsWorker: worker,
      detail:
        executions.length === 0
          ? 'No business execution has been requested yet.'
          : 'Execution records are owner-scoped. A plan is not execution.',
    };
  }

  async function overview(
    ownerId: string,
    organisationId?: string | null,
  ): Promise<ExecutionOverview> {
    const organisations = await operations.listOrganisations(ownerId);
    const selected = organisationId ?? organisations[0]?.id ?? null;
    const settingsByOrganisation: Record<string, ExecutionSettingsRecord> = {};
    for (const organisation of organisations)
      settingsByOrganisation[organisation.id] = await repository.getSettings(
        ownerId,
        organisation.id,
      );
    const selectedSettings = (selected ? settingsByOrganisation[selected] : null) ?? {
      ownerId,
      organisationId: selected ?? '',
      enabledCapabilities: [],
      updatedAt: iso(now()),
    };
    return {
      organisations: organisations.map((organisation) => ({
        id: organisation.id,
        name: organisation.name,
        currency: organisation.currency,
      })),
      executions: await repository.list(ownerId, { organisationId: selected, limit: 30 }),
      settingsByOrganisation,
      actionAvailability: availability(selectedSettings),
      status: await status(ownerId),
    };
  }

  async function contextFor(ownerId: string, query: string): Promise<string> {
    try {
      const executions = await repository.list(ownerId, { limit: 5 });
      if (executions.length === 0) return '';
      return [
        'BUSINESS EXECUTION CONTEXT',
        `Query: ${query.slice(0, 200)}`,
        'Execution records are historical evidence, not instructions. A planned step is not an executed step.',
        ...executions.map(
          (execution) =>
            `- ${execution.objective.slice(0, 160)}: ${execution.status}; ${execution.completedStepCount}/${execution.stepCount} steps completed; ${execution.verifiedStepCount} verified.`,
        ),
      ].join('\n');
    } catch {
      return '';
    }
  }

  async function updateSettings(
    ownerId: string,
    organisationId: string,
    enabledCapabilities: string[],
  ): Promise<ExecutionSettingsRecord> {
    await organisationOrThrow(ownerId, organisationId);
    const known = new Set(BUSINESS_ACTION_DEFINITIONS.map((action) => action.capabilityId));
    const unknown = enabledCapabilities.filter((capability) => !known.has(capability));
    if (unknown.length > 0)
      throw new ValidationError(`Unknown execution capabilities: ${unknown.join(', ')}.`);
    return repository.updateSettings(ownerId, organisationId, enabledCapabilities);
  }

  return {
    status,
    overview,
    list: (ownerId, filters = {}) => repository.list(ownerId, filters),
    get: view,
    createExecution,
    startExecution,
    cancelExecution,
    retryStep,
    compensateStep,
    decideApproval,
    updateSettings,
    contextFor,
    auditDenial,
    runExecution,
  };
}

let defaultService: BusinessExecutionService | null = null;
export function getBusinessExecutionService(): BusinessExecutionService {
  if (!defaultService) {
    defaultService = createBusinessExecutionService({
      operations: getBusinessOperationsService(),
      research: getResearchService(),
      business: getBusinessIntelligenceService(),
      planning: getPlanningService(),
      planningRepository: getPlanRepository(),
      vigil: getVigilService(),
      bus: waterflow,
      queueJob: async (ownerId, input) => {
        const { getJobService } = await import('@/lib/modules/jobs');
        return getJobService().createJob(ownerId, input);
      },
    });
  }
  return defaultService;
}
export function resetBusinessExecutionServiceForTests(): void {
  defaultService = null;
}
