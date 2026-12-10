import { ConflictError, ValidationError } from '@/lib/platform/errors';
import type { ExecutionAdapter, ExecutionAdapterResult } from '@/lib/modules/planning/execution';

import { WorkspaceError } from './errors';
import { getWorkspaceService, type WorkspaceService } from './service';

interface AdapterDefinition {
  capabilityId: string;
  operation: string;
  description: string;
  risk: ExecutionAdapter['risk'];
  approvalPolicy: ExecutionAdapter['approvalPolicy'];
  inputSchema: string;
}

const ADAPTERS: readonly AdapterDefinition[] = [
  {
    capabilityId: 'google.drive.search',
    operation: 'google.drive.search',
    description: 'Search owner-authorised Google Drive files.',
    risk: 'low',
    approvalPolicy: 'none',
    inputSchema: 'DriveSearchInput',
  },
  {
    capabilityId: 'google.drive.upload',
    operation: 'google.drive.upload',
    description: 'Upload a bounded owner-approved file to Google Drive.',
    risk: 'medium',
    approvalPolicy: 'task',
    inputSchema: '{ name, mimeType, contentBase64?, parentId? }',
  },
  {
    capabilityId: 'google.drive.organise',
    operation: 'google.drive.organise',
    description: 'Create folders, rename, move, share, trash or restore Drive files.',
    risk: 'high',
    approvalPolicy: 'task',
    inputSchema: '{ action, fileId?, name?, parentId?, role?, type? }',
  },
  {
    capabilityId: 'google.docs.create',
    operation: 'google.docs.create',
    description: 'Create a private Google Doc and verify its content.',
    risk: 'medium',
    approvalPolicy: 'task',
    inputSchema: '{ title, body?, parentId? }',
  },
  {
    capabilityId: 'google.docs.update',
    operation: 'google.docs.update',
    description: 'Append, replace, format, list or add tables to a Google Doc.',
    risk: 'high',
    approvalPolicy: 'task',
    inputSchema: '{ documentId, updates?, title? }',
  },
  {
    capabilityId: 'google.docs.read',
    operation: 'google.docs.read',
    description: 'Read a Google Doc.',
    risk: 'low',
    approvalPolicy: 'none',
    inputSchema: '{ documentId }',
  },
  {
    capabilityId: 'google.sheets.read',
    operation: 'google.sheets.read',
    description: 'Read or analyse a Google Sheet.',
    risk: 'low',
    approvalPolicy: 'none',
    inputSchema: '{ spreadsheetId, range?, analyze? }',
  },
  {
    capabilityId: 'google.sheets.update',
    operation: 'google.sheets.update',
    description: 'Create, write, append, format or sort a Google Sheet.',
    risk: 'high',
    approvalPolicy: 'task',
    inputSchema: '{ action, spreadsheetId, range?, values? }',
  },
  {
    capabilityId: 'google.slides.create',
    operation: 'google.slides.create',
    description: 'Create a Google Slides presentation from an outline.',
    risk: 'medium',
    approvalPolicy: 'task',
    inputSchema: '{ title, subtitle?, slides: [...] }',
  },
  {
    capabilityId: 'google.forms.create',
    operation: 'google.forms.create',
    description: 'Create a Google Form with supported questions.',
    risk: 'medium',
    approvalPolicy: 'task',
    inputSchema: '{ title, description?, questions: [...] }',
  },
  {
    capabilityId: 'google.forms.responses',
    operation: 'google.forms.responses',
    description: 'Read or summarise Google Forms responses.',
    risk: 'low',
    approvalPolicy: 'none',
    inputSchema: '{ formId, summarize?, pageSize?, pageToken? }',
  },
  {
    capabilityId: 'google.workspace.verify',
    operation: 'google.workspace.verify',
    description: 'Verify Google Workspace APIs with real provider calls.',
    risk: 'low',
    approvalPolicy: 'none',
    inputSchema: '{ serviceId? }',
  },
];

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
      errorCode: 'google_workspace_request_rejected',
      detail: error.message,
      externalState: 'not_attempted',
    };
  }
  return {
    status: 'failed',
    errorCode: 'google_workspace_adapter_error',
    detail: error instanceof Error ? error.message : 'The Google Workspace adapter failed.',
    externalState: 'not_attempted',
  };
}

export interface WorkspaceAdapterOptions {
  service?: WorkspaceService;
}

export function createWorkspaceExecutionAdapters(
  options: WorkspaceAdapterOptions = {},
): ExecutionAdapter[] {
  const service = options.service ?? getWorkspaceService();
  return ADAPTERS.map((definition) => ({
    capabilityId: definition.capabilityId,
    description: definition.description,
    risk: definition.risk,
    timeoutMs: 180_000,
    inputSchema: definition.inputSchema,
    outputSchema: 'WorkspaceExecuteResult',
    approvalPolicy: definition.approvalPolicy,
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
          externalState: 'confirmed',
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
            : 'The Workspace adapter could not verify the provider state.',
      });
    },
  }));
}
