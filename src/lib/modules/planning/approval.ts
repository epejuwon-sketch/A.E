import { ConflictError } from '@/lib/platform/errors';

import type { PlanApproval, PlanTask } from './types';
import { payloadHash } from './validation';

export const APPROVAL_ACTIONS = {
  plan: 'plan.approve',
  task: 'task.execute',
} as const;

export function planApprovalHash(
  plan: { intendedOutcome: string; summary: string; risk: string },
  tasks: readonly Pick<
    PlanTask,
    | 'id'
    | 'title'
    | 'description'
    | 'capabilities'
    | 'expectedOutputs'
    | 'risk'
    | 'optional'
    | 'status'
  >[],
): string {
  return payloadHash({
    intendedOutcome: plan.intendedOutcome,
    summary: plan.summary,
    risk: plan.risk,
    tasks: tasks
      .filter((task) => !task.optional || task.status !== 'skipped')
      .map((task) => ({
        id: task.id,
        title: task.title,
        description: task.description,
        capabilities: task.capabilities,
        expectedOutputs: task.expectedOutputs,
        risk: task.risk,
      })),
  });
}

export function taskApprovalHash(
  task: Pick<
    PlanTask,
    'id' | 'title' | 'description' | 'capabilities' | 'inputs' | 'expectedOutputs' | 'risk'
  >,
): string {
  return payloadHash({
    taskId: task.id,
    title: task.title,
    description: task.description,
    capabilities: task.capabilities,
    inputs: task.inputs,
    expectedOutputs: task.expectedOutputs,
    risk: task.risk,
  });
}

export function approvalExpiry(now: Date, ttlMinutes: number): string {
  return new Date(now.getTime() + ttlMinutes * 60_000).toISOString();
}

export function approvalIsExpired(approval: PlanApproval, now: Date): boolean {
  return approval.expiresAt !== null && approval.expiresAt <= now.toISOString();
}

export function assertApprovalPayload(approval: PlanApproval, currentHash: string): void {
  if (approval.payloadHash !== currentHash) {
    throw new ConflictError(
      'The approved action changed after approval. A fresh approval is required.',
    );
  }
}

export function assertApprovalUsable(approval: PlanApproval, currentHash: string, now: Date): void {
  if (approval.status !== 'approved') {
    throw new ConflictError('This action does not have an approved authorisation.');
  }
  if (approvalIsExpired(approval, now)) {
    throw new ConflictError('This approval has expired. A fresh approval is required.');
  }
  assertApprovalPayload(approval, currentHash);
}
