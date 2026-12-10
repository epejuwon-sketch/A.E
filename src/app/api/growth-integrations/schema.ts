import { z } from 'zod';

const isoDate = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/);

export const externalConnectionCreate = z
  .object({
    organisationId: z.uuid(),
    provider: z.enum(['google_analytics_4', 'google_search_console']),
    propertyRef: z.string().trim().min(1).max(500),
  })
  .strict();

export const externalSync = z
  .object({
    startDate: isoDate.optional(),
    endDate: isoDate.optional(),
    mode: z.enum(['manual', 'scheduled', 'backfill']).optional(),
  })
  .strict();
