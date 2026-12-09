import { z } from 'zod';

import { SKILL_CATEGORIES, SKILL_PERMISSIONS, SKILL_TYPES } from './catalog';
import { SKILL_ID_PATTERN, skillIoSchema, workflowStepSchema } from './manifest';

const skillId = z.string().trim().regex(SKILL_ID_PATTERN);
const version = z.number().int().min(1).max(100_000);
const dependencies = z
  .array(
    z.object({
      skillId,
      minVersion: version.optional(),
    }),
  )
  .max(10);
const source = z.object({
  kind: z.enum(['none', 'inline']),
  content: z.string().max(50_000),
});
const execution = z.object({
  timeoutMs: z.number().int().min(1_000).max(120_000).optional(),
  maxRetries: z.number().int().min(0).max(2).optional(),
  idempotent: z.boolean().optional(),
  maxInputChars: z.number().int().min(1_000).max(100_000).optional(),
  maxOutputChars: z.number().int().min(1_000).max(100_000).optional(),
  maxRunsPerHour: z.number().int().min(1).max(100).optional(),
});

export const createSkillSchema = z.object({
  id: skillId,
  name: z.string().trim().min(3).max(120),
  description: z.string().trim().min(10).max(2_000),
  purpose: z.string().trim().min(10).max(2_000),
  category: z.enum(SKILL_CATEGORIES),
  type: z.enum(SKILL_TYPES),
  permissions: z.array(z.enum(SKILL_PERMISSIONS)).min(1).max(10),
  requiredCapabilities: z.array(z.string().trim().max(120)).max(30).optional(),
  requiredIntegrations: z.array(z.string().trim().max(120)).max(20).optional(),
  inputSchema: skillIoSchema,
  outputSchema: skillIoSchema,
  instructions: z.string().max(20_000).optional(),
  steps: z.array(workflowStepSchema).max(20).optional(),
  dependencies: dependencies.optional(),
  source: source.optional(),
  execution: execution.optional(),
});

export const updateSkillSchema = createSkillSchema
  .omit({ id: true })
  .partial()
  .refine((value) => Object.keys(value).length > 0, {
    message: 'Provide at least one draft field to update.',
  });

export const generateDraftSchema = z.object({
  objective: z.string().trim().min(10).max(2_000),
  category: z.enum(SKILL_CATEGORIES).optional(),
  type: z.enum(SKILL_TYPES).optional(),
  researchId: z.uuid().nullable().optional(),
});

export const researchActionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('start'),
    objective: z.string().trim().min(10).max(2_000).optional(),
  }),
  z.object({ action: z.literal('import'), researchId: z.uuid() }),
]);

export const skillJobActionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('activate'),
    version,
    validationHash: z
      .string()
      .trim()
      .regex(/^[a-f0-9]{64}$/),
  }),
  z.object({
    action: z.literal('rollback'),
    version,
    reason: z.string().trim().min(3).max(500),
  }),
  z.object({
    action: z.literal('run'),
    version: version.optional(),
    input: z.record(z.string(), z.unknown()).default({}),
  }),
  z.object({
    action: z.literal('suspend'),
    reason: z.string().trim().min(3).max(500),
  }),
]);

export const gapRequestSchema = z.object({
  request: z.string().trim().min(3).max(4_000),
});
