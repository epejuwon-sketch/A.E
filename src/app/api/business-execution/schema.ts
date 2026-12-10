import { z } from 'zod';

const step = z
  .object({
    capabilityId: z.string().trim().min(3).max(120),
    title: z.string().trim().max(300).optional(),
    input: z.record(z.string(), z.unknown()),
  })
  .strict();

export const createExecutionSchema = z
  .object({
    organisationId: z.uuid(),
    objective: z.string().trim().min(3).max(4_000),
    sourceType: z
      .enum([
        'organisation',
        'project',
        'opportunity',
        'workflow',
        'sop',
        'support_ticket',
        'report',
        'business_plan',
        'growth_campaign',
        'growth_experiment',
      ])
      .nullable()
      .optional(),
    sourceId: z.string().trim().max(200).nullable().optional(),
    conversationId: z.string().trim().max(200).nullable().optional(),
    steps: z.array(step).min(1).max(10).optional(),
  })
  .strict()
  .refine((value) => Boolean(value.sourceType) === Boolean(value.sourceId), {
    message: 'A source type and source id must be provided together.',
    path: ['sourceId'],
  });

export const updateExecutionSettingsSchema = z
  .object({
    organisationId: z.uuid(),
    enabledCapabilities: z.array(z.string().trim().min(3).max(120)).max(40),
  })
  .strict();

export const decideExecutionApprovalSchema = z
  .object({ decision: z.enum(['approved', 'rejected']) })
  .strict();
