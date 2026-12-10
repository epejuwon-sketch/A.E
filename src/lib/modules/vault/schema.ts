import { z } from 'zod';

import { VAULT_CREDENTIAL_SOURCES, VAULT_SCOPES } from './types';

const variableName = z
  .string()
  .trim()
  .min(2)
  .max(128)
  .regex(
    /^[A-Z][A-Z0-9_]{1,127}$/,
    'Credential variable names must be uppercase environment names.',
  );

export const credentialPreviewSchema = z
  .object({
    content: z.string().min(1).max(1_048_576),
    fileName: z
      .string()
      .trim()
      .max(200)
      .regex(/^[^/\\]+\.(env|txt)$/i, 'Only .env and .txt files are supported.')
      .optional()
      .nullable(),
    format: z.enum(VAULT_CREDENTIAL_SOURCES).optional(),
    scope: z.enum(VAULT_SCOPES).optional(),
  })
  .strict();

export const credentialImportSchema = credentialPreviewSchema
  .extend({
    selected: z.array(variableName).min(1).max(200),
    confirmReplace: z.boolean().optional(),
    confirmReplacements: z.array(variableName).max(200).optional(),
  })
  .strict();

export const credentialRevokeSchema = z
  .object({
    confirmation: z.string().trim().min(1).max(128),
  })
  .strict();

export type CredentialPreviewInput = z.infer<typeof credentialPreviewSchema>;
export type CredentialImportRequest = z.infer<typeof credentialImportSchema>;
