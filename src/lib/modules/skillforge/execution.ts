import type { ExecutionAdapter } from '@/lib/modules/planning/execution';

import { getSkillforgeService } from './service';

/**
 * Planning tasks can reference an active skill by its stable capability id.
 * The adapter delegates to the governed Skillforge runtime; it never runs
 * generated code inside the application process.
 */
export function skillCapabilityAdapter(capabilityId: string): ExecutionAdapter | null {
  if (!capabilityId.startsWith('skill.')) return null;
  return {
    capabilityId,
    description: 'Execute an active Skillforge version through the bounded runtime.',
    risk: 'medium',
    timeoutMs: 120_000,
    approvalPolicy: 'task',
    async execute(context) {
      try {
        const result = await getSkillforgeService().executeRun(
          context.ownerId,
          capabilityId,
          null,
          context.input,
          {
            planId: context.planId,
            taskId: context.taskId,
            approvalId: context.approvalId,
          },
        );
        return {
          status: 'completed',
          output: result.output,
          externalState: 'not_attempted',
        };
      } catch (error) {
        return {
          status: 'failed',
          errorCode:
            error && typeof error === 'object' && 'code' in error
              ? String((error as { code?: unknown }).code)
              : 'skill_execution_failed',
          detail: error instanceof Error ? error.message : 'Skill execution failed.',
          externalState: 'not_attempted',
        };
      }
    },
    verify(_context, result) {
      return Promise.resolve({
        verified: result.status === 'completed' && result.output !== undefined,
        detail: 'The Skillforge runtime validated the declared output schema before returning.',
      });
    },
  };
}
