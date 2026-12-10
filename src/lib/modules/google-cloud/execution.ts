import type { ExecutionAdapter, ExecutionAdapterResult } from '@/lib/modules/planning/execution';

import { CLOUD_OPERATIONS } from './catalog';
import { getGoogleCloudService } from './index';
import type { GoogleCloudService } from './service';

export interface CloudAdapterOptions {
  service?: GoogleCloudService;
}

function riskFor(operation: string): ExecutionAdapter['risk'] {
  if (operation.includes('storage.delete')) return 'critical';
  if (operation.includes('run.deploy') || operation.includes('run.rollback')) return 'high';
  if (operation.includes('storage.upload') || operation.includes('builds.create')) return 'high';
  return 'low';
}

function failure(error: unknown): ExecutionAdapterResult {
  const message =
    error instanceof Error && 'publicMessage' in error
      ? String(error.publicMessage)
      : error instanceof Error
        ? error.message
        : 'The Google Cloud operation failed.';
  return {
    status: 'failed',
    errorCode: 'cloud_operation_failed',
    detail: message,
    externalState: 'unknown',
  };
}

export function createCloudExecutionAdapters(
  options: CloudAdapterOptions = {},
): ExecutionAdapter[] {
  const service = options.service ?? getGoogleCloudService();
  return CLOUD_OPERATIONS.map((definition) => ({
    capabilityId: definition.operation,
    description: definition.description,
    risk: riskFor(definition.operation),
    timeoutMs: definition.mutating ? 180_000 : 60_000,
    inputSchema: 'Google Cloud operation input',
    outputSchema: 'CloudOperationResult',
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
            ? 'A provider read-back confirmed the Cloud resource state.'
            : 'The Cloud adapter could not verify the provider state.',
      });
    },
  }));
}
