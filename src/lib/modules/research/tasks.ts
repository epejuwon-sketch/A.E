import { ValidationError } from '@/lib/platform/errors';
import { waterflow, type WaterflowBus } from '@/lib/modules/waterflow/bus';
import { createEnvelope, WATERFLOW_TOPICS } from '@/lib/modules/waterflow/events';
import { approvalExpiry, taskApprovalHash } from '@/lib/modules/planning/approval';
import { getPlanRepository } from '@/lib/modules/planning/sqlite-repository';
import type {
  CreatePlanRecordInput,
  CreateTaskRecordInput,
  PlanDetail,
  PlanRepository,
  RequestUnderstanding,
} from '@/lib/modules/planning/types';

import type {
  ResearchDetail,
  ResearchFindingRecord,
  ResearchTaskConversion,
  ResearchTaskDraft,
} from './types';

export interface ResearchTaskBridgeOptions {
  plans?: Pick<PlanRepository, 'create' | 'findByIdempotency' | 'appendEvent'>;
  bus?: WaterflowBus;
  now?: () => Date;
}

const DISCLAIMER =
  'Research findings are evidence, not permission. Consequential actions remain subject to the existing owner approval policy.';

function evidenceIdsFor(findings: readonly ResearchFindingRecord[]): string[] {
  return [...new Set(findings.flatMap((finding) => finding.evidenceIds))].slice(0, 40);
}

function toDraft(task: PlanDetail['tasks'][number]): ResearchTaskDraft {
  return {
    id: task.id,
    key: task.key,
    title: task.title,
    description: task.description,
    kind: task.kind,
    risk: task.risk,
    approvalRequired: task.approvalRequired,
    capabilities: task.capabilities,
    dependsOn: task.dependencies,
    expectedOutputs: task.expectedOutputs,
    evidenceIds: [],
  };
}

function conversionFor(
  detail: ResearchDetail,
  plan: PlanDetail,
  evidenceByTask: Map<string, string[]>,
): ResearchTaskConversion {
  return {
    researchId: detail.id,
    planId: plan.id,
    planStatus: plan.status,
    intendedOutcome: plan.intendedOutcome,
    summary: plan.summary,
    tasks: plan.tasks.map((task) => ({
      ...toDraft(task),
      evidenceIds: evidenceByTask.get(task.id) ?? [],
    })),
    approvalsRequired: plan.approvals.filter((approval) => approval.status === 'pending').length,
    disclaimer: DISCLAIMER,
  };
}

export async function createTasksFromResearch(
  ownerId: string,
  detail: ResearchDetail,
  options: ResearchTaskBridgeOptions = {},
): Promise<ResearchTaskConversion> {
  const repository = options.plans ?? getPlanRepository();
  const bus = options.bus ?? waterflow;
  const now = options.now ?? (() => new Date());
  const report = detail.latestReport;
  if (!report) {
    throw new ValidationError('A research report must exist before it can become tasks.');
  }
  const usableFindings = detail.findings.filter(
    (finding) => finding.status === 'corroborated' || finding.status === 'single_source',
  );
  if (usableFindings.length === 0) {
    throw new ValidationError(
      'This research has no evidence-backed findings. It cannot create an actionable plan yet.',
    );
  }
  const idempotencyKey = `research:${detail.id}:report:${report.version}:tasks:v1`;
  const existing = await repository.findByIdempotency(ownerId, idempotencyKey);
  if (existing) {
    return conversionFor(detail, existing, new Map());
  }

  const at = now();
  const uncertain = detail.findings.filter(
    (finding) =>
      finding.status === 'conflicting' ||
      finding.status === 'insufficient' ||
      finding.status === 'single_source',
  );
  const allEvidence = evidenceIdsFor(detail.findings);
  const uncertainEvidence = evidenceIdsFor(uncertain);
  const reviewId = crypto.randomUUID();
  const verifyId = crypto.randomUUID();
  const planStepId = crypto.randomUUID();
  const executeId = crypto.randomUUID();
  const verifyOutcomeId = crypto.randomUUID();

  const tasks: CreateTaskRecordInput[] = [
    {
      id: reviewId,
      key: 'review_evidence',
      sequence: 1,
      title: 'Review the research evidence and scope',
      description:
        'Read the cited report, confirm the objective and decide whether the evidence is sufficient for action. Research is not permission to act.',
      kind: 'review',
      status: 'pending',
      capabilities: ['research.report.generate'],
      inputs: [`Research report version ${report.version}`, ...allEvidence.slice(0, 10)],
      expectedOutputs: ['Owner decision on whether the evidence supports a next step'],
      preconditions: ['A preserved research report with citations'],
      dependsOnTaskIds: [],
      risk: 'low',
      approvalRequired: false,
      optional: false,
      conditional: null,
      estimatedComplexity: 'small',
    },
    {
      id: verifyId,
      key: 'verify_uncertain_findings',
      sequence: 2,
      title: 'Resolve uncertain or conflicting evidence',
      description:
        'Investigate the recorded gaps, single-source findings and conflicts. Do not treat an unresolved claim as established.',
      kind: 'research',
      status: 'pending',
      capabilities: ['research.web.search', 'research.source.retrieve'],
      inputs: [
        ...uncertainEvidence.slice(0, 10),
        ...detail.gaps.filter((gap) => gap.status === 'open').map((gap) => gap.reason),
      ],
      expectedOutputs: ['Updated evidence or an explicit unresolved-gap note'],
      preconditions: ['A configured and verified search provider when external evidence is needed'],
      dependsOnTaskIds: [reviewId],
      risk: 'medium',
      approvalRequired: false,
      optional: uncertain.length === 0,
      conditional: uncertain.length === 0 ? 'No uncertain findings were recorded.' : null,
      estimatedComplexity: 'medium',
    },
    {
      id: planStepId,
      key: 'prepare_next_step',
      sequence: 3,
      title: 'Prepare a bounded implementation plan',
      description:
        'Turn the supported findings into a concrete next step with owners, dependencies, budgets and success measures. Do not execute it yet.',
      kind: 'draft',
      status: 'pending',
      capabilities: ['planning.validate'],
      inputs: [report.markdown.slice(0, 8_000)],
      expectedOutputs: ['A bounded implementation plan linked to the research'],
      preconditions: ['Owner has reviewed the evidence'],
      dependsOnTaskIds: [reviewId],
      risk: 'medium',
      approvalRequired: false,
      optional: false,
      conditional: null,
      estimatedComplexity: 'medium',
    },
    {
      id: executeId,
      key: 'execute_approved_next_step',
      sequence: 4,
      title: 'Execute the approved next step',
      description:
        'Carry out the reviewed next step only after exact owner approval. External actions must continue through the existing permission and approval system.',
      kind: 'action',
      status: 'awaiting_approval',
      capabilities: ['automation.owner_approved', 'planning.validate'],
      inputs: ['Approved implementation plan'],
      expectedOutputs: ['A verified result or a recorded failure'],
      preconditions: ['Exact owner approval for this task', 'Research evidence remains current'],
      dependsOnTaskIds: [verifyId, planStepId],
      risk: 'high',
      approvalRequired: true,
      optional: false,
      conditional: null,
      estimatedComplexity: 'large',
    },
    {
      id: verifyOutcomeId,
      key: 'verify_outcome',
      sequence: 5,
      title: 'Verify the outcome',
      description:
        'Check the result against the expected output and record what actually happened. Do not report success without read-back evidence.',
      kind: 'verification',
      status: 'pending',
      capabilities: ['research.source.assess'],
      inputs: ['Execution result'],
      expectedOutputs: ['Verified outcome or explicit failure note'],
      preconditions: ['An execution attempt has completed'],
      dependsOnTaskIds: [executeId],
      risk: 'low',
      approvalRequired: false,
      optional: false,
      conditional: null,
      estimatedComplexity: 'small',
    },
  ];

  const understanding: RequestUnderstanding = {
    kind: 'multi_step',
    confidence: 0.9,
    intendedOutcome: 'Convert verified research into reviewed, permission-gated next steps.',
    requiresPlan: true,
    requirements: [
      'Preserve the research citations',
      'Resolve or explicitly retain uncertainty',
      'Require exact owner approval before consequential action',
    ],
    constraints: ['Research findings do not grant execution permission'],
    expectedDeliverables: ['A reviewed implementation plan', 'A verified outcome'],
    suggestedCapabilities: ['research.report.generate', 'planning.validate'],
    missingInformation: detail.gaps.filter((gap) => gap.status === 'open').map((gap) => gap.reason),
    clarificationQuestion: null,
    risks: ['Acting on single-source or conflicting findings without review'],
    externalDependencies: ['Search provider for unresolved evidence'],
    approvalRequirements: ['Exact owner approval for execution tasks'],
    risk: 'high',
    rationale: 'Generated deterministically from recorded research findings and gaps.',
  };

  const taskApprovals = tasks
    .filter((task) => task.approvalRequired)
    .map((task) => ({
      id: crypto.randomUUID(),
      taskId: task.id,
      scope: 'task' as const,
      action: 'task.execute',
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
      requestedAt: at.toISOString(),
      expiresAt: approvalExpiry(at, 24 * 60),
    }));

  const input: CreatePlanRecordInput = {
    id: crypto.randomUUID(),
    conversationId: null,
    sourceMessageId: null,
    originalRequest: `Convert the research report “${detail.title}” into reviewed tasks.`,
    intendedOutcome: 'Turn supported research into a reviewed, permission-gated next step.',
    summary: `Created from research ${detail.id}. ${DISCLAIMER}`,
    status: taskApprovals.length > 0 ? 'awaiting_approval' : 'draft',
    risk: 'high',
    requiresApproval: taskApprovals.length > 0,
    provider: 'research',
    model: detail.model,
    plannerVersion: 'research-bridge-1.0.0',
    executionSupport: 'adapter',
    correlationId: detail.correlationId,
    idempotencyKey,
    understanding,
    context: {
      conversationId: null,
      conversationMessageCount: 0,
      memoryCount: 0,
      documentCount: 0,
      conflictCount: detail.findings.filter((finding) => finding.status === 'conflicting').length,
      sources: detail.sources
        .filter((source) => source.state === 'retrieved' || source.state === 'internal')
        .slice(0, 20)
        .map((source) => source.title),
      boundedChars: Math.min(20_000, report.markdown.length),
    },
    tasks,
    approvals: taskApprovals,
  };

  const plan = await repository.create(ownerId, input);
  await repository.appendEvent(ownerId, {
    planId: plan.id,
    taskId: null,
    topic: 'task.plan.created',
    payload: { researchId: detail.id, taskCount: tasks.length },
    correlationId: detail.correlationId,
  });
  void bus.publish(
    createEnvelope(WATERFLOW_TOPICS.researchTasksCreated, 'research.tasks', {
      researchId: detail.id,
      planId: plan.id,
      taskCount: tasks.length,
      approvalsRequired: taskApprovals.length,
    }),
  );
  return conversionFor(
    detail,
    plan,
    new Map([
      [reviewId, allEvidence],
      [verifyId, uncertainEvidence],
      [planStepId, allEvidence],
    ]),
  );
}
