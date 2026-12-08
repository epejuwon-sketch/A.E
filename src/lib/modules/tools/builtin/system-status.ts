import { z } from 'zod';

import { getEnvStatus } from '@/lib/platform/env';
import { ok } from '@/lib/platform/result';
import { APP_VERSION } from '@/lib/version';

import { defineTool } from '../types';

const inputSchema = z.object({
  includeWarnings: z.boolean().default(false),
});

/**
 * Read-only diagnostic tool. It is the reference implementation of the tool
 * contract and reports configuration state without exposing any secret value.
 */
export const systemStatusTool = defineTool({
  name: 'system.status',
  description: 'Report A E configuration health, version and capability state.',
  risk: 'read',
  input: inputSchema,
  execute: (input) => {
    const status = getEnvStatus();
    return Promise.resolve(
      ok({
        version: APP_VERSION,
        environment: status.environment,
        configured: status.ok,
        capabilities: status.capabilities,
        issues: status.issues.map((issue) => issue.variable),
        warnings: input.includeWarnings ? status.warnings.map((issue) => issue.variable) : [],
      }),
    );
  },
});
