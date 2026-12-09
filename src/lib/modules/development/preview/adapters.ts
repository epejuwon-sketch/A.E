import { ConflictError, NotFoundError, ValidationError } from '@/lib/platform/errors';

import type { ExecutionAdapter, ExecutionAdapterResult } from '@/lib/modules/planning/execution';

import { getDevelopmentService, type DevelopmentService } from '../workspace/service';
import { getPreviewService, type PreviewService } from './service';

function text(input: Record<string, unknown>, key: string): string | null {
  const value = input[key];
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
}

function boolean(input: Record<string, unknown>, key: string): boolean {
  return input[key] === true;
}

function number(input: Record<string, unknown>, key: string): number | null {
  const value = input[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function failure(error: unknown): ExecutionAdapterResult {
  if (
    error instanceof ValidationError ||
    error instanceof ConflictError ||
    error instanceof NotFoundError
  ) {
    return {
      status: 'blocked',
      errorCode: 'preview_request_rejected',
      detail: error.message,
      externalState: 'not_attempted',
    };
  }
  return {
    status: 'failed',
    errorCode: 'preview_adapter_error',
    detail: error instanceof Error ? error.message : 'The preview adapter failed.',
    externalState: 'unknown',
  };
}

async function workspaceIdFor(
  development: DevelopmentService,
  ownerId: string,
  input: Record<string, unknown>,
): Promise<string> {
  const id = text(input, 'workspaceId');
  if (id) return id;
  const name = text(input, 'workspaceName');
  if (name) {
    const workspaces = await development.listWorkspaces(ownerId, { limit: 50 });
    const match = workspaces.items.find((entry) => entry.name.toLowerCase() === name.toLowerCase());
    if (match) return match.id;
  }
  throw new ValidationError(
    'A development workspace is required. Create or select a workspace before this task.',
  );
}

function previewIdFor(input: Record<string, unknown>): string {
  const id = text(input, 'previewId');
  if (!id) throw new ValidationError('A preview id is required.');
  return id;
}

export interface PreviewAdapterOptions {
  service?: PreviewService;
  development?: DevelopmentService;
}

export function createPreviewAdapters(options: PreviewAdapterOptions = {}): ExecutionAdapter[] {
  const previews = options.service ?? getPreviewService();
  const development = options.development ?? getDevelopmentService();

  const build: ExecutionAdapter = {
    capabilityId: 'development.preview.build',
    description: 'Run the workspace project build inside the isolated command runner.',
    risk: 'high',
    timeoutMs: 300_000,
    inputSchema: '{ workspaceId | workspaceName }',
    outputSchema: 'Build process, output directory and artifact',
    approvalPolicy: 'task',
    async execute(context) {
      try {
        const workspaceId = await workspaceIdFor(development, context.ownerId, context.input);
        const outcome = await previews.build(context.ownerId, workspaceId, {
          taskId: context.taskId,
          planId: context.planId,
          idempotencyKey: `${context.idempotencyKey}:build`,
          correlationId: context.correlationId,
        });
        return {
          status: 'completed',
          output: {
            processId: outcome.process.id,
            status: outcome.process.status,
            exitCode: outcome.process.exitCode,
            outputDir: outcome.outputDir,
            artifactId: outcome.artifact?.id ?? null,
          },
          externalState: 'not_attempted',
        };
      } catch (error) {
        return failure(error);
      }
    },
  };

  const create: ExecutionAdapter = {
    capabilityId: 'development.preview.create',
    description: 'Create and start an isolated temporary preview for a supported static project.',
    risk: 'high',
    timeoutMs: 180_000,
    inputSchema: '{ workspaceId | workspaceName, build?, outputDir?, expiresMinutes? }',
    outputSchema: 'Preview record with lifecycle, build and health state',
    approvalPolicy: 'task',
    async execute(context) {
      try {
        const workspaceId = await workspaceIdFor(development, context.ownerId, context.input);
        const result = await previews.create(context.ownerId, {
          workspaceId,
          taskId: context.taskId,
          planId: context.planId,
          idempotencyKey: context.idempotencyKey,
          outputDir: text(context.input, 'outputDir'),
          expiresMinutes: number(context.input, 'expiresMinutes'),
          build: boolean(context.input, 'build'),
          allowDuplicate: boolean(context.input, 'allowDuplicate'),
        });
        return {
          status: 'completed',
          output: {
            previewId: result.preview.id,
            state: result.preview.state,
            healthStatus: result.preview.healthStatus,
            build: result.preview.build,
            expiresAt: result.preview.expiresAt,
          },
          externalState: 'confirmed',
        };
      } catch (error) {
        return failure(error);
      }
    },
  };

  const inspect: ExecutionAdapter = {
    capabilityId: 'development.preview.inspect',
    description: 'Inspect preview lifecycle, health history and verification metadata.',
    risk: 'low',
    timeoutMs: 10_000,
    inputSchema: '{ previewId }',
    outputSchema: 'Preview detail',
    approvalPolicy: 'none',
    async execute(context) {
      try {
        const detail = await previews.get(context.ownerId, previewIdFor(context.input));
        return { status: 'completed', output: detail, externalState: 'not_attempted' };
      } catch (error) {
        return failure(error);
      }
    },
  };

  const start: ExecutionAdapter = {
    capabilityId: 'development.preview.start',
    description: 'Start a stopped preview through a fresh isolated runtime.',
    risk: 'high',
    timeoutMs: 180_000,
    inputSchema: '{ previewId }',
    outputSchema: 'New preview runtime and access link',
    approvalPolicy: 'task',
    async execute(context) {
      try {
        const result = await previews.restart(context.ownerId, previewIdFor(context.input));
        return {
          status: 'completed',
          output: {
            previewId: result.preview.id,
            state: result.preview.state,
            healthStatus: result.preview.healthStatus,
            expiresAt: result.preview.expiresAt,
          },
          externalState: 'confirmed',
        };
      } catch (error) {
        return failure(error);
      }
    },
  };

  const stop: ExecutionAdapter = {
    capabilityId: 'development.preview.stop',
    description: 'Stop a preview runtime and revoke its access tokens.',
    risk: 'medium',
    timeoutMs: 30_000,
    inputSchema: '{ previewId }',
    outputSchema: 'Preview record',
    approvalPolicy: 'task',
    async execute(context) {
      try {
        const preview = await previews.stop(context.ownerId, previewIdFor(context.input));
        return { status: 'completed', output: preview, externalState: 'confirmed' };
      } catch (error) {
        return failure(error);
      }
    },
  };

  const health: ExecutionAdapter = {
    capabilityId: 'development.preview.health',
    description: 'Run an actual HTTP health check against the isolated preview socket.',
    risk: 'low',
    timeoutMs: 20_000,
    inputSchema: '{ previewId }',
    outputSchema: 'Preview health detail',
    approvalPolicy: 'none',
    async execute(context) {
      try {
        const detail = await previews.health(context.ownerId, previewIdFor(context.input));
        return { status: 'completed', output: detail, externalState: 'not_attempted' };
      } catch (error) {
        return failure(error);
      }
    },
  };

  const verify: ExecutionAdapter = {
    capabilityId: 'development.preview.verify',
    description: 'Open the preview in a restricted browser and capture real viewport evidence.',
    risk: 'medium',
    timeoutMs: 180_000,
    inputSchema: '{ previewId }',
    outputSchema: 'Preview verification report and screenshot references',
    approvalPolicy: 'task',
    async execute(context) {
      try {
        const detail = await previews.verify(context.ownerId, previewIdFor(context.input));
        const status = detail.verification?.status;
        return {
          status:
            status === 'passed' ? 'completed' : status === 'unavailable' ? 'blocked' : 'failed',
          output: detail,
          ...(status === 'passed'
            ? {}
            : {
                errorCode: 'preview_verification_failed',
                detail: 'Browser verification did not pass.',
              }),
          externalState: 'not_attempted',
        };
      } catch (error) {
        return failure(error);
      }
    },
  };

  const logs: ExecutionAdapter = {
    capabilityId: 'development.preview.logs',
    description: 'Read bounded logs from the isolated preview runtime.',
    risk: 'low',
    timeoutMs: 10_000,
    inputSchema: '{ previewId }',
    outputSchema: 'Bounded log text',
    approvalPolicy: 'none',
    async execute(context) {
      try {
        const logs = await previews.logs(context.ownerId, previewIdFor(context.input));
        return { status: 'completed', output: { logs }, externalState: 'not_attempted' };
      } catch (error) {
        return failure(error);
      }
    },
  };

  const cleanup: ExecutionAdapter = {
    capabilityId: 'development.preview.cleanup',
    description: 'Stop the runtime, revoke tokens and preserve the audit record.',
    risk: 'medium',
    timeoutMs: 30_000,
    inputSchema: '{ previewId }',
    outputSchema: 'Cleaned preview record',
    approvalPolicy: 'task',
    async execute(context) {
      try {
        const preview = await previews.cleanup(context.ownerId, previewIdFor(context.input));
        return { status: 'completed', output: preview, externalState: 'confirmed' };
      } catch (error) {
        return failure(error);
      }
    },
  };

  return [build, create, inspect, start, stop, health, verify, logs, cleanup];
}
