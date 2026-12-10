import { z } from 'zod';

export const connectEmailSchema = z
  .object({
    loginHint: z.string().trim().max(320).optional(),
  })
  .strict();

export const scanEmailSchema = z
  .object({
    mode: z.enum(['incremental', 'full']).optional(),
  })
  .strict();

export const updateEmailAccountSchema = z
  .object({
    scanFrequency: z.enum(['manual', 'daily', 'weekly']).optional(),
    lookbackDays: z.number().int().min(30).max(3_650).optional(),
    retentionDays: z.number().int().min(1).max(3_650).optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: 'At least one account setting is required.',
  });
