import { getDefaultProvider } from '@/lib/modules/intelligence';
import { getPersonalService, personalCapabilityContext } from '@/lib/modules/google-personal';
import { getGoogleCloudService, googleCloudCapabilityContext } from '@/lib/modules/google-cloud';
import { getWorkspaceService, workspaceCapabilityContext } from '@/lib/modules/google-workspace';
import { createPersonalExecutionAdapters } from '@/lib/modules/google-personal/execution';
import { createCloudExecutionAdapters } from '@/lib/modules/google-cloud/execution';
import { createDigitalExecutionAdapters } from '@/lib/modules/google-digital/execution';
import {
  getGoogleDigitalService,
  googleDigitalCapabilityContext,
} from '@/lib/modules/google-digital';
import { createWorkspaceExecutionAdapters } from '@/lib/modules/google-workspace/execution';
import { NotImplementedError, NotFoundError, ValidationError } from '@/lib/platform/errors';
import { ConflictError } from '@/lib/platform/errors';
import { createEnvelope, WATERFLOW_TOPICS } from '@/lib/modules/waterflow/events';
import { waterflow, type WaterflowBus } from '@/lib/modules/waterflow/bus';

import { approvalIsExpired, assertApprovalPayload, taskApprovalHash } from './approval';
import { capabilityCatalogue } from './capabilities';
import { assertPlanTransition, assertTaskTransition } from './lifecycle';
import type { PlanRepository } from './types';
import { getPlanRepository } from './sqlite-repository';
import { createDevelopmentAdapters } from '@/lib/modules/development/adapters';
import { createPreviewAdapters } from '@/lib/modules/development/preview/adapters';
import { createProjectAdapters } from '@/lib/modules/development/projects/adapters';
import { getDevelopmentEnvironment } from '@/lib/modules/development/environment/status';
import { getSkillforgeService, type SkillCapabilitySummary } from '@/lib/modules/skillforge';
import { skillCapabilityAdapter } from '@/lib/modules/skillforge/execution';

export interface ExecutionAdapterContext {
  ownerId: string;
  planId: string;
  taskId: string;
  capabilityId: string;
  input: Record<string, unknown>;
  idempotencyKey: string;
  approvalId: string | null;
  correlationId: string;
}

export interface ExecutionAdapterResult {
  status: 'completed' | 'failed' | 'blocked';
  output?: unknown;
  errorCode?: string;
  detail?: string;
  /** Adapters must be honest about whether an external side effect may have occurred. */
  externalState?: 'not_attempted' | 'unknown' | 'confirmed';
}

export interface ExecutionAdapter {
  capabilityId: string;
  description?: string;
  risk?: 'low' | 'medium' | 'high' | 'critical';
  timeoutMs?: number;
  inputSchema?: string;
  outputSchema?: string;
  approvalPolicy?: 'none' | 'plan' | 'task';
  execute(context: ExecutionAdapterContext): Promise<ExecutionAdapterResult>;
  verify?(
    context: ExecutionAdapterContext,
    result: ExecutionAdapterResult,
  ): Promise<{ verified: boolean; detail?: string }>;
}

export interface ExecutionRequest {
  idempotencyKey: string;
  approvalId?: string | null;
  input?: Record<string, unknown>;
}

export interface ExecutionResult {
  taskId: string;
  status: 'completed' | 'failed' | 'blocked';
  detail: string;
  output?: unknown;
  alreadyCompleted: boolean;
}

export interface ExecutionGateway {
  execute(
    ownerId: string,
    planId: string,
    taskId: string,
    request: ExecutionRequest,
  ): Promise<ExecutionResult>;
}

export interface ExecutionGatewayOptions {
  repository?: PlanRepository;
  adapters?: readonly ExecutionAdapter[];
  dynamicAdapter?: (capabilityId: string) => ExecutionAdapter | null;
  bus?: WaterflowBus;
  now?: () => Date;
}

export function createExecutionGateway(options: ExecutionGatewayOptions = {}): ExecutionGateway {
  const repository = options.repository ?? getPlanRepository();
  const bus = options.bus ?? waterflow;
  const now = options.now ?? (() => new Date());
  const adapters = new Map(
    (options.adapters ?? []).map((adapter) => [adapter.capabilityId, adapter]),
  );

  function publish(
    topic: (typeof WATERFLOW_TOPICS)[keyof typeof WATERFLOW_TOPICS],
    payload: Record<string, unknown>,
  ): void {
    void bus.publish(createEnvelope(topic, 'planning.execution', payload));
  }

  return {
    async execute(ownerId, planId, taskId, request): Promise<ExecutionResult> {
      if (
        !request.idempotencyKey ||
        request.idempotencyKey.length < 8 ||
        request.idempotencyKey.length > 128
      ) {
        throw new ValidationError('A stable idempotency key is required.');
      }
      const plan = await repository.get(ownerId, planId);
      if (!plan) throw new NotFoundError('Plan not found.');
      const task = plan.tasks.find((entry) => entry.id === taskId);
      if (!task) throw new NotFoundError('Task not found.');

      if (task.status === 'completed' && task.idempotencyKey === request.idempotencyKey) {
        return {
          taskId,
          status: 'completed',
          detail:
            'This idempotency key already completed the task; the stored result was returned.',
          output: task.result,
          alreadyCompleted: true,
        };
      }
      if (!['approved', 'ready', 'running'].includes(plan.status)) {
        throw new ConflictError('The plan is not approved and ready for execution.');
      }
      if (task.status !== 'ready') {
        throw new ConflictError('The task is not ready for execution.');
      }

      const provider = await getDefaultProvider().status();
      const storage = await repository.describe();
      let development = { storageReady: false, commandReady: false, previewState: 'unavailable' };
      try {
        const developmentStatus = await getDevelopmentEnvironment().status();
        development = {
          storageReady: developmentStatus.storage.state === 'ready',
          commandReady: developmentStatus.commandRunner.state === 'ready',
          previewState: developmentStatus.preview.state,
        };
      } catch {
        // Development capabilities remain unavailable when the environment cannot be inspected.
      }
      let workspace: ReturnType<typeof workspaceCapabilityContext> | undefined;
      let personal: ReturnType<typeof personalCapabilityContext> | undefined;
      let cloud: ReturnType<typeof googleCloudCapabilityContext> | undefined;
      let digital: ReturnType<typeof googleDigitalCapabilityContext> | undefined;
      try {
        const [workspaceStatus, personalStatus, cloudStatus, digitalStatus] = await Promise.all([
          getWorkspaceService().status(ownerId),
          getPersonalService().status(ownerId),
          getGoogleCloudService().status(ownerId),
          getGoogleDigitalService().status(ownerId),
        ]);
        workspace = workspaceCapabilityContext(workspaceStatus);
        personal = personalCapabilityContext(personalStatus);
        cloud = googleCloudCapabilityContext(cloudStatus);
        digital = googleDigitalCapabilityContext(digitalStatus);
      } catch {
        // Google capabilities remain unavailable when the connection cannot be inspected.
      }
      let skills:
        | {
            records: SkillCapabilitySummary[];
          }
        | undefined = undefined;
      try {
        skills = await getSkillforgeService().capabilityContext(ownerId);
      } catch {
        // Active skills remain unavailable when Skillforge storage cannot be inspected.
      }
      const catalogue = capabilityCatalogue({
        provider,
        storageReady: storage.state === 'ready',
        ...(workspace ? { workspace } : {}),
        ...(personal ? { personal } : {}),
        ...(cloud ? { cloud } : {}),
        ...(digital ? { digital } : {}),
        ...(skills ? { skills } : {}),
        development,
      });
      if (task.capabilities.length !== 1) {
        throw new NotImplementedError(
          'This foundation supports execution contracts for exactly one capability per task.',
        );
      }
      const capabilityId = task.capabilities[0]!;
      const descriptor = catalogue.find((entry) => entry.id === capabilityId);
      if (!descriptor) throw new ValidationError('The task capability is not registered.');
      if (!descriptor.runnable) throw new ConflictError('The task capability is not runnable.');

      const adapter = adapters.get(capabilityId) ?? options.dynamicAdapter?.(capabilityId) ?? null;
      if (!adapter) {
        throw new NotImplementedError(
          `No execution adapter is installed for ${capabilityId}. A plan is not an executed task.`,
        );
      }

      if (task.approvalRequired) {
        if (!request.approvalId) {
          throw new ConflictError(
            'This task requires an explicit, fresh approval before execution.',
          );
        }
        const approval = await repository.getApproval(ownerId, planId, request.approvalId);
        if (!approval || approval.scope !== 'task' || approval.taskId !== task.id) {
          throw new NotFoundError('Task approval not found.');
        }
        if (approval.status !== 'approved') {
          throw new ConflictError('This task approval is not usable.');
        }
        if (approvalIsExpired(approval, now())) {
          await repository.updateApproval(ownerId, planId, approval.id, {
            status: 'expired',
            decidedAt: now().toISOString(),
          });
          throw new ConflictError('This task approval has expired.');
        }
        assertApprovalPayload(approval, taskApprovalHash(task));
        await repository.updateApproval(ownerId, planId, approval.id, {
          status: 'consumed',
          consumedAt: now().toISOString(),
          decidedAt: now().toISOString(),
          reason: 'Consumed before execution to prevent replay.',
        });
      }

      if (plan.status !== 'running') {
        assertPlanTransition(plan.status, 'running');
        await repository.updatePlanStatus(ownerId, planId, 'running');
      }
      assertTaskTransition(task.status, 'running');
      await repository.updateTask(ownerId, planId, task.id, {
        status: 'running',
        startedAt: now().toISOString(),
        attemptCount: task.attemptCount + 1,
        idempotencyKey: request.idempotencyKey,
      });
      publish(WATERFLOW_TOPICS.taskStarted, { planId, taskId });

      const adapterInput = {
        ...request.input,
        taskInputs: task.inputs,
        preconditions: task.preconditions,
        expectedOutputs: task.expectedOutputs,
      };
      let result: ExecutionAdapterResult;
      try {
        result = await adapter.execute({
          ownerId,
          planId,
          taskId,
          capabilityId,
          input: adapterInput,
          idempotencyKey: request.idempotencyKey,
          approvalId: request.approvalId ?? null,
          correlationId: plan.correlationId,
        });
      } catch (error) {
        result = {
          status: 'failed',
          errorCode: 'adapter_error',
          detail: error instanceof Error ? error.message : 'The execution adapter failed.',
          externalState: 'unknown',
        };
      }

      if (result.status === 'completed' && adapter.verify) {
        try {
          const verification = await adapter.verify(
            {
              ownerId,
              planId,
              taskId,
              capabilityId,
              input: adapterInput,
              idempotencyKey: request.idempotencyKey,
              approvalId: request.approvalId ?? null,
              correlationId: plan.correlationId,
            },
            result,
          );
          if (!verification.verified) {
            result = {
              status: 'failed',
              errorCode: 'verification_failed',
              detail: verification.detail ?? 'The adapter result could not be verified.',
              externalState: result.externalState ?? 'unknown',
            };
          }
        } catch (error) {
          result = {
            status: 'failed',
            errorCode: 'verification_failed',
            detail: error instanceof Error ? error.message : 'Result verification failed.',
            externalState: result.externalState ?? 'unknown',
          };
        }
      }

      const timestamp = now().toISOString();
      if (result.status === 'completed') {
        await repository.updateTask(ownerId, planId, task.id, {
          status: 'completed',
          completedAt: timestamp,
          result: result.output ?? null,
          failureCode: null,
          failureDetail: null,
          blockerCode: null,
          blockerDetail: null,
        });
        publish(WATERFLOW_TOPICS.taskCompleted, {
          planId,
          taskId,
          externalState: result.externalState ?? 'confirmed',
        });
      } else if (result.status === 'blocked') {
        await repository.updateTask(ownerId, planId, task.id, {
          status: 'blocked',
          blockerCode: result.errorCode ?? 'adapter_blocked',
          blockerDetail: result.detail ?? 'The adapter blocked this task.',
        });
        publish(WATERFLOW_TOPICS.taskBlocked, {
          planId,
          taskId,
          code: result.errorCode ?? 'adapter_blocked',
        });
      } else {
        await repository.updateTask(ownerId, planId, task.id, {
          status: 'failed',
          failedAt: timestamp,
          failureCode: result.errorCode ?? 'adapter_failed',
          failureDetail: result.detail ?? 'The adapter failed.',
        });
        publish(WATERFLOW_TOPICS.taskFailed, {
          planId,
          taskId,
          code: result.errorCode ?? 'adapter_failed',
          externalState: result.externalState ?? 'unknown',
        });
      }

      if (result.status === 'completed') {
        const afterTask = await repository.get(ownerId, planId);
        if (afterTask) {
          for (const candidate of afterTask.tasks) {
            if (candidate.status !== 'pending') continue;
            const dependenciesComplete = candidate.dependencies.every((dependency) => {
              const dependencyTask = afterTask.tasks.find((entry) => entry.id === dependency);
              return dependencyTask?.status === 'completed' || dependencyTask?.status === 'skipped';
            });
            if (!dependenciesComplete) continue;
            await repository.updateTask(ownerId, planId, candidate.id, {
              status: 'ready',
              blockerCode: null,
              blockerDetail: null,
            });
            publish(WATERFLOW_TOPICS.taskReady, { planId, taskId: candidate.id });
          }
        }
      }

      const refreshed = await repository.get(ownerId, planId);
      if (refreshed) {
        const required = refreshed.tasks.filter((entry) => !entry.optional);
        const allCompleted = required.every((entry) =>
          ['completed', 'skipped'].includes(entry.status),
        );
        const anyFailed = required.some((entry) => entry.status === 'failed');
        const nextPlanStatus = allCompleted ? 'completed' : anyFailed ? 'failed' : 'running';
        if (refreshed.status !== nextPlanStatus) {
          assertPlanTransition(refreshed.status, nextPlanStatus);
          await repository.updatePlanStatus(ownerId, planId, nextPlanStatus, {
            completedAt: allCompleted ? timestamp : null,
            lastErrorCode: anyFailed ? 'task_failed' : null,
          });
        }
      }

      return {
        taskId,
        status: result.status,
        detail:
          result.detail ??
          (result.status === 'completed'
            ? 'The adapter reported a completed task and any configured verification passed.'
            : 'The task did not complete.'),
        output: result.output,
        alreadyCompleted: false,
      };
    },
  };
}

let gateway: ExecutionGateway | null = null;

/** Production gateway installs the development adapters; other capabilities remain uninstalled. */
export function getExecutionGateway(): ExecutionGateway {
  gateway ??= createExecutionGateway({
    dynamicAdapter: skillCapabilityAdapter,
    adapters: [
      ...createDevelopmentAdapters(),
      ...createPreviewAdapters(),
      ...createProjectAdapters(),
      ...createWorkspaceExecutionAdapters(),
      ...createPersonalExecutionAdapters(),
      ...createCloudExecutionAdapters(),
      ...createDigitalExecutionAdapters(),
    ],
  });
  return gateway;
}

export function resetExecutionGatewayForTests(): void {
  gateway = null;
}
