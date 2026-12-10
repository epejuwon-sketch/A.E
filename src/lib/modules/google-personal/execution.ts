import type { ExecutionAdapter, ExecutionAdapterResult } from '@/lib/modules/planning/execution';
import { WorkspaceError } from '@/lib/modules/google-workspace/errors';
import { ConflictError, ValidationError } from '@/lib/platform/errors';

import { PERSONAL_OPERATIONS } from './catalog';
import { getPersonalService, type PersonalService } from './service';

function failure(error: unknown): ExecutionAdapterResult {
  if (error instanceof WorkspaceError) {
    const blocked =
      error.code === 'validation_error' ||
      error.code === 'forbidden' ||
      error.code === 'conflict' ||
      error.code === 'unauthenticated';
    return {
      status: blocked ? 'blocked' : 'failed',
      errorCode: error.providerCode,
      detail: error.publicMessage,
      externalState: error.retryable ? 'unknown' : 'not_attempted',
    };
  }
  if (error instanceof ValidationError || error instanceof ConflictError) {
    return {
      status: 'blocked',
      errorCode: 'google_personal_request_rejected',
      detail: error.message,
      externalState: 'not_attempted',
    };
  }
  return {
    status: 'failed',
    errorCode: 'google_personal_adapter_error',
    detail: error instanceof Error ? error.message : 'The Google personal adapter failed.',
    externalState: 'not_attempted',
  };
}

function riskFor(operation: string, mutating: boolean): ExecutionAdapter['risk'] {
  if (operation === 'google.gmail.send') return 'high';
  if (operation.startsWith('google.calendar.event.')) return 'high';
  if (operation.startsWith('google.contacts.')) return 'medium';
  return mutating ? 'medium' : 'low';
}

export interface PersonalAdapterOptions {
  service?: PersonalService;
}

export function createPersonalExecutionAdapters(
  options: PersonalAdapterOptions = {},
): ExecutionAdapter[] {
  const service = options.service ?? getPersonalService();
  return PERSONAL_OPERATIONS.map((definition) => ({
    capabilityId: definition.operation,
    description: definition.description,
    risk: riskFor(definition.operation, definition.mutating),
    timeoutMs: 120_000,
    inputSchema: 'Google personal operation input',
    outputSchema: 'PersonalOperationResult',
    approvalPolicy: definition.approvalRequired ? 'task' : 'none',
    async execute(context): Promise<ExecutionAdapterResult> {
      try {
        const result = await service.execute(context.ownerId, definition.operation, context.input, {
          idempotencyKey: context.idempotencyKey,
        });
        return {
          status: 'completed',
          output: {
            ...result.output,
            resourceId: result.resourceId,
            resourceUrl: result.resourceUrl,
            detail: result.detail,
            verified: result.verified,
          },
          detail: result.detail,
          externalState: result.verified ? 'confirmed' : 'unknown',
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
            ? 'Google returned the resource after the operation.'
            : 'The Google personal adapter could not verify the provider state.',
      });
    },
  }));
}
