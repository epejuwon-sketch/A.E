import { ConflictError } from '@/lib/platform/errors';

import type { PlanStatus, TaskStatus } from './types';

const PLAN_TRANSITIONS: Record<PlanStatus, readonly PlanStatus[]> = {
  draft: ['validating', 'cancelled'],
  validating: ['awaiting_approval', 'approved', 'ready', 'blocked', 'failed', 'cancelled'],
  awaiting_approval: ['approved', 'rejected', 'blocked', 'cancelled', 'expired'],
  approved: ['ready', 'running', 'awaiting_approval', 'blocked', 'cancelled', 'expired'],
  ready: ['running', 'blocked', 'cancelled', 'expired'],
  running: ['completed', 'failed', 'blocked', 'cancelled'],
  blocked: ['ready', 'failed', 'cancelled', 'expired'],
  completed: [],
  failed: ['ready', 'cancelled'],
  cancelled: [],
  rejected: [],
  expired: [],
};

const TASK_TRANSITIONS: Record<TaskStatus, readonly TaskStatus[]> = {
  pending: ['ready', 'awaiting_approval', 'blocked', 'cancelled', 'skipped'],
  ready: ['running', 'awaiting_approval', 'blocked', 'cancelled', 'skipped'],
  awaiting_approval: ['ready', 'blocked', 'cancelled', 'skipped'],
  running: ['completed', 'failed', 'blocked', 'cancelled'],
  blocked: ['ready', 'failed', 'cancelled', 'skipped'],
  completed: [],
  failed: ['ready', 'cancelled'],
  cancelled: [],
  skipped: [],
};

export function canTransitionPlan(from: PlanStatus, to: PlanStatus): boolean {
  return from === to || PLAN_TRANSITIONS[from].includes(to);
}

export function assertPlanTransition(from: PlanStatus, to: PlanStatus): void {
  if (!canTransitionPlan(from, to)) {
    throw new ConflictError(`A plan cannot move from ${from} to ${to}.`);
  }
}

export function canTransitionTask(from: TaskStatus, to: TaskStatus): boolean {
  return from === to || TASK_TRANSITIONS[from].includes(to);
}

export function assertTaskTransition(from: TaskStatus, to: TaskStatus): void {
  if (!canTransitionTask(from, to)) {
    throw new ConflictError(`A task cannot move from ${from} to ${to}.`);
  }
}

export function planIsTerminal(status: PlanStatus): boolean {
  return ['completed', 'cancelled', 'rejected', 'expired'].includes(status);
}

export function taskIsTerminal(status: TaskStatus): boolean {
  return ['completed', 'cancelled', 'skipped'].includes(status);
}

export function taskIsActionable(status: TaskStatus): boolean {
  return status === 'ready' || status === 'pending';
}
