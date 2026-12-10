import { z } from 'zod';

import type { RegisteredJobType } from './types';

const isoDate = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/);

export const GROWTH_JOB_TYPES: readonly RegisteredJobType[] = [
  {
    id: 'growth.integration.sync',
    name: 'Growth integration sync',
    description:
      'Synchronises a verified Google Analytics 4 property or Search Console site into owner-scoped growth observations.',
    implementationState: 'implemented',
    runnable: true,
    reason: null,
    approvalPolicy: 'none',
    requiredPermissions: ['growth.integrations.sync'],
    defaultTimeoutMs: 180_000,
    defaultMaxRetries: 2,
    notifyOnComplete: true,
    capabilityIds: ['growth.integrations.sync'],
    payloadSchema: z
      .object({
        connectionId: z.uuid(),
        startDate: isoDate.optional(),
        endDate: isoDate.optional(),
        mode: z.enum(['manual', 'scheduled', 'backfill']).optional(),
      })
      .strict(),
  },
];
