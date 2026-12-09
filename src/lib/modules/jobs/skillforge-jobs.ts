import { z } from 'zod';

import type { RegisteredJobType } from './types';

const skillId = z
  .string()
  .trim()
  .regex(/^skill\.[a-z0-9][a-z0-9._-]{2,80}$/);
const version = z.number().int().min(1).max(100_000);
const validationHash = z
  .string()
  .trim()
  .regex(/^[a-f0-9]{64}$/);

export const SKILLFORGE_JOB_TYPES: readonly RegisteredJobType[] = [
  {
    id: 'skillforge.skill.activate',
    name: 'Activate Skillforge version',
    description: 'Activates one validated skill version through an exact-payload owner approval.',
    implementationState: 'implemented',
    runnable: true,
    reason: null,
    approvalPolicy: 'required',
    requiredPermissions: ['skillforge.manage'],
    defaultTimeoutMs: 30_000,
    defaultMaxRetries: 0,
    notifyOnComplete: true,
    capabilityIds: [],
    payloadSchema: z
      .object({
        skillId,
        version,
        validationHash,
      })
      .strict(),
  },
  {
    id: 'skillforge.skill.rollback',
    name: 'Rollback Skillforge version',
    description: 'Restores a previously validated skill version through exact owner approval.',
    implementationState: 'implemented',
    runnable: true,
    reason: null,
    approvalPolicy: 'required',
    requiredPermissions: ['skillforge.manage'],
    defaultTimeoutMs: 30_000,
    defaultMaxRetries: 0,
    notifyOnComplete: true,
    capabilityIds: [],
    payloadSchema: z
      .object({
        skillId,
        version,
        reason: z.string().trim().min(3).max(500),
      })
      .strict(),
  },
  {
    id: 'skillforge.skill.run',
    name: 'Run Skillforge skill',
    description:
      'Executes an active, validated skill through the bounded runtime after exact approval.',
    implementationState: 'implemented',
    runnable: true,
    reason: null,
    approvalPolicy: 'required',
    requiredPermissions: ['skillforge.execute'],
    defaultTimeoutMs: 120_000,
    defaultMaxRetries: 0,
    notifyOnComplete: true,
    capabilityIds: [],
    payloadSchema: z
      .object({
        skillId,
        version: version.optional(),
        input: z.record(z.string(), z.unknown()).default({}),
      })
      .strict(),
  },
];
