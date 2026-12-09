import { ConflictError } from '@/lib/platform/errors';
import { payloadHash } from '@/lib/modules/planning/validation';

import type { BrowserApprovalRecord, BrowserWorkflowRecord } from './types';

export const BROWSER_APPROVAL_ACTION = 'browser.workflow.execute' as const;

export function workflowApprovalHash(
  workflow: Pick<
    BrowserWorkflowRecord,
    'id' | 'sessionId' | 'targetOrigin' | 'steps' | 'expectedOutcomes' | 'risk'
  >,
): string {
  return payloadHash({
    workflowId: workflow.id,
    sessionId: workflow.sessionId,
    targetOrigin: workflow.targetOrigin,
    steps: workflow.steps.map((step) => ({
      key: step.key,
      action: step.action,
      description: step.description,
      locator: step.locator ?? null,
      value: step.value ?? null,
      option: step.option ?? null,
      url: step.url ?? null,
      expected: step.expected,
      timeoutMs: step.timeoutMs,
      risk: step.risk,
      approvalRequired: step.approvalRequired,
    })),
    expectedOutcomes: workflow.expectedOutcomes,
    risk: workflow.risk,
  });
}

export function browserApprovalExpired(approval: BrowserApprovalRecord, now = new Date()): boolean {
  return approval.expiresAt <= now.toISOString();
}

export function assertBrowserApprovalUsable(
  approval: BrowserApprovalRecord | null,
  currentHash: string,
  now = new Date(),
): asserts approval is BrowserApprovalRecord {
  if (!approval) {
    throw new ConflictError('This browser workflow requires an owner approval before execution.');
  }
  if (approval.status !== 'approved') {
    throw new ConflictError('This browser workflow does not have an approved authorisation.');
  }
  if (browserApprovalExpired(approval, now)) {
    throw new ConflictError(
      'This browser workflow approval has expired. A fresh approval is required.',
    );
  }
  if (approval.payloadHash !== currentHash) {
    throw new ConflictError(
      'The browser workflow changed after approval. A fresh approval is required.',
    );
  }
}
