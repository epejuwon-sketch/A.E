import { z } from 'zod';

import type { RegisteredJobType } from './types';

export const FINANCE_JOB_TYPES: readonly RegisteredJobType[] = [
  {
    id: 'finance.recurring_cost.due',
    name: 'Recurring cost reminder',
    description:
      'Notifies the owner when a recorded recurring cost reaches its next due date. It does not initiate a payment.',
    implementationState: 'implemented',
    runnable: true,
    reason: null,
    approvalPolicy: 'none',
    requiredPermissions: ['finance.read'],
    defaultTimeoutMs: 30_000,
    defaultMaxRetries: 1,
    notifyOnComplete: false,
    capabilityIds: [],
    payloadSchema: z.object({ recurringCostId: z.uuid() }).strict(),
  },
];
