import type { ExecutionAdapter, ExecutionAdapterResult } from '@/lib/modules/planning/execution';

import { DIGITAL_OPERATIONS } from './catalog';
import { getGoogleDigitalService } from './index';
import type { DigitalService } from './service';

export interface DigitalAdapterOptions {
  service?: DigitalService;
}

function failure(error: unknown): ExecutionAdapterResult {
  const message =
    error instanceof Error && 'publicMessage' in error
      ? String(error.publicMessage)
      : error instanceof Error
        ? error.message
        : 'The Google digital operation failed.';
  return {
    status: 'failed',
    errorCode: 'digital_operation_failed',
    detail: message,
    externalState: 'unknown',
  };
}

export function createDigitalExecutionAdapters(
  options: DigitalAdapterOptions = {},
): ExecutionAdapter[] {
  const service = options.service ?? getGoogleDigitalService();
  return DIGITAL_OPERATIONS.map((definition) => ({
    capabilityId: definition.operation,
    description: definition.description,
    risk: definition.risk,
    timeoutMs: definition.mutating ? 180_000 : 90_000,
    inputSchema: 'Google digital operation input',
    outputSchema: 'DigitalOperationResult',
    approvalPolicy: definition.approvalRequired ? 'task' : 'none',
    async execute(context): Promise<ExecutionAdapterResult> {
      try {
        const result = await service.execute(context.ownerId, definition.operation, context.input);
        return {
          status: 'completed',
          output: {
            ...result.output,
            resourceId: result.resourceId,
            resourceUrl: result.resourceUrl,
            detail: result.detail,
            verified: result.verified,
            observations: result.limitations,
            untrusted: true,
          },
          detail: result.detail,
          externalState: definition.mutating
            ? result.verified
              ? 'confirmed'
              : 'unknown'
            : 'not_attempted',
        };
      } catch (error) {
        return failure(error);
      }
    },
    verify(_context, result) {
      const output =
        typeof result.output === 'object' && result.output !== null
          ? (result.output as Record<string, unknown>)
          : {};
      return Promise.resolve({
        verified: output.verified === true,
        detail:
          output.verified === true
            ? 'The Google digital adapter returned provider read-back evidence.'
            : 'The Google digital adapter could not verify the provider state.',
      });
    },
  }));
}
