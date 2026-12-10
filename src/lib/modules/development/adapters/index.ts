import { ConflictError, NotFoundError, ValidationError } from '@/lib/platform/errors';

import type { ExecutionAdapter, ExecutionAdapterResult } from '@/lib/modules/planning/execution';

import { getDevelopmentService, type DevelopmentService } from '../workspace/service';
import { verifyArtifact, verifyFile, verifyProcess } from '../verification';
import type { ArtifactType, ProjectType } from '../types';

const PROJECT_TYPES = new Set<ProjectType>([
  'website',
  'web_application',
  'mobile_application',
  'game',
  'script',
  'data_analysis',
  'documentation',
  'design_prototype',
  'creative_3d',
]);

const ARTIFACT_TYPES = new Set<ArtifactType>([
  'source',
  'project',
  'test_report',
  'build_output',
  'documentation',
  'data_output',
  'configuration_template',
  'preview_metadata',
]);

function text(input: Record<string, unknown>, key: string): string | null {
  const value = input[key];
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
}

function optionalText(input: Record<string, unknown>, key: string): string | null {
  const value = input[key];
  return typeof value === 'string' ? value : null;
}

function projectType(input: Record<string, unknown>): ProjectType {
  const value = text(input, 'projectType');
  if (!value || !PROJECT_TYPES.has(value as ProjectType)) {
    throw new ValidationError('A supported project type is required.');
  }
  return value as ProjectType;
}

function artifactType(input: Record<string, unknown>): ArtifactType {
  const value = text(input, 'artifactType');
  if (!value || !ARTIFACT_TYPES.has(value as ArtifactType)) return 'source';
  return value as ArtifactType;
}

async function workspaceIdFor(
  service: DevelopmentService,
  ownerId: string,
  input: Record<string, unknown>,
): Promise<string> {
  const id = text(input, 'workspaceId');
  if (id) return id;
  const name = text(input, 'workspaceName');
  if (name) {
    const workspace = await service.listWorkspaces(ownerId, { limit: 50 });
    const match = workspace.items.find((entry) => entry.name.toLowerCase() === name.toLowerCase());
    if (match) return match.id;
  }
  throw new ValidationError(
    'A development workspace is required. Create or select a workspace before this task.',
  );
}

function failure(error: unknown): ExecutionAdapterResult {
  if (
    error instanceof ValidationError ||
    error instanceof ConflictError ||
    error instanceof NotFoundError
  ) {
    return {
      status: 'blocked',
      errorCode: 'development_request_rejected',
      detail: error.message,
      externalState: 'not_attempted',
    };
  }
  return {
    status: 'failed',
    errorCode: 'development_adapter_error',
    detail: error instanceof Error ? error.message : 'The development adapter failed.',
    externalState: 'not_attempted',
  };
}

export interface DevelopmentAdapterOptions {
  service?: DevelopmentService;
}

export function createDevelopmentAdapters(
  options: DevelopmentAdapterOptions = {},
): ExecutionAdapter[] {
  const service = options.service ?? getDevelopmentService();

  const workspaceCreate: ExecutionAdapter = {
    capabilityId: 'development.workspace.create',
    description: 'Create an owner-scoped development workspace.',
    risk: 'medium',
    timeoutMs: 30_000,
    inputSchema: '{ name, description?, projectType }',
    outputSchema: 'WorkspaceRecord',
    approvalPolicy: 'none',
    async execute(context) {
      try {
        const workspace = await service.createWorkspace(context.ownerId, {
          name: text(context.input, 'name') ?? 'Untitled workspace',
          description: optionalText(context.input, 'description') ?? '',
          projectType: projectType(context.input),
          planId: context.planId ?? null,
          taskId: context.taskId ?? null,
        });
        return { status: 'completed', output: workspace, externalState: 'not_attempted' };
      } catch (error) {
        return failure(error);
      }
    },
  };

  const workspaceInspect: ExecutionAdapter = {
    capabilityId: 'development.workspace.inspect',
    description: 'Inspect an owner-scoped development workspace and its manifest.',
    risk: 'low',
    timeoutMs: 10_000,
    inputSchema: '{ workspaceId | workspaceName }',
    outputSchema: 'WorkspaceDetail',
    approvalPolicy: 'none',
    async execute(context) {
      try {
        const workspaceId = await workspaceIdFor(service, context.ownerId, context.input);
        const workspace = await service.getWorkspace(context.ownerId, workspaceId);
        if (!workspace) throw new NotFoundError('Development workspace not found.');
        return { status: 'completed', output: workspace, externalState: 'not_attempted' };
      } catch (error) {
        return failure(error);
      }
    },
  };

  const workspaceClose: ExecutionAdapter = {
    capabilityId: 'development.workspace.close',
    description: 'Close a workspace without deleting its files.',
    risk: 'medium',
    timeoutMs: 10_000,
    inputSchema: '{ workspaceId }',
    outputSchema: 'WorkspaceRecord',
    approvalPolicy: 'none',
    async execute(context) {
      try {
        const workspaceId = await workspaceIdFor(service, context.ownerId, context.input);
        const workspace = await service.closeWorkspace(context.ownerId, workspaceId);
        return { status: 'completed', output: workspace, externalState: 'not_attempted' };
      } catch (error) {
        return failure(error);
      }
    },
  };

  const fileCreate: ExecutionAdapter = {
    capabilityId: 'development.file.create',
    description: 'Create a text file inside a development workspace.',
    risk: 'medium',
    timeoutMs: 10_000,
    inputSchema: '{ workspaceId | workspaceName, path, content, artifactType? }',
    outputSchema: 'FileRecord and verification result',
    approvalPolicy: 'task',
    async execute(context) {
      try {
        const workspaceId = await workspaceIdFor(service, context.ownerId, context.input);
        const file = await service.createFile(context.ownerId, workspaceId, {
          path: text(context.input, 'path') ?? '',
          content: optionalText(context.input, 'content') ?? '',
          taskId: context.taskId,
        });
        const verification = await verifyFile(
          service,
          context.ownerId,
          workspaceId,
          file.path,
          file.contentHash,
        );
        const artifact = await service.registerArtifact(context.ownerId, workspaceId, {
          path: file.path,
          artifactType: artifactType(context.input),
          taskId: context.taskId,
          verificationStatus: verification.status,
          metadata: { verified: verification.deliveryVerified },
        });
        if (verification.status !== 'passed') {
          return {
            status: 'failed',
            errorCode: 'verification_failed',
            detail: 'The file was written but its hash verification did not pass.',
            output: { file, verification, artifact },
            externalState: 'not_attempted',
          };
        }
        return {
          status: 'completed',
          output: { file, verification, artifact },
          externalState: 'not_attempted',
        };
      } catch (error) {
        return failure(error);
      }
    },
  };

  const fileRead: ExecutionAdapter = {
    capabilityId: 'development.file.read',
    description: 'Read a text file from a development workspace.',
    risk: 'low',
    timeoutMs: 10_000,
    inputSchema: '{ workspaceId | workspaceName, path }',
    outputSchema: 'FileReadResult',
    approvalPolicy: 'none',
    async execute(context) {
      try {
        const workspaceId = await workspaceIdFor(service, context.ownerId, context.input);
        const result = await service.readFile(
          context.ownerId,
          workspaceId,
          text(context.input, 'path') ?? '',
        );
        return { status: 'completed', output: result, externalState: 'not_attempted' };
      } catch (error) {
        return failure(error);
      }
    },
  };

  const fileEdit: ExecutionAdapter = {
    capabilityId: 'development.file.edit',
    description: 'Edit text inside an existing workspace file with a recorded revision.',
    risk: 'medium',
    timeoutMs: 10_000,
    inputSchema: '{ workspaceId | workspaceName, path, oldText, newText, replaceAll? }',
    outputSchema: 'FileRecord and verification result',
    approvalPolicy: 'task',
    async execute(context) {
      try {
        const workspaceId = await workspaceIdFor(service, context.ownerId, context.input);
        const file = await service.editFile(context.ownerId, workspaceId, {
          path: text(context.input, 'path') ?? '',
          oldText: optionalText(context.input, 'oldText') ?? '',
          newText: optionalText(context.input, 'newText') ?? '',
          replaceAll: context.input.replaceAll === true,
          expectedHash: optionalText(context.input, 'expectedHash'),
          taskId: context.taskId,
        });
        const verification = await verifyFile(
          service,
          context.ownerId,
          workspaceId,
          file.path,
          file.contentHash,
        );
        const artifact = await service.registerArtifact(context.ownerId, workspaceId, {
          path: file.path,
          artifactType: 'source',
          taskId: context.taskId,
          verificationStatus: verification.status,
        });
        if (verification.status !== 'passed') {
          return {
            status: 'failed',
            errorCode: 'verification_failed',
            detail: 'The file was edited but its hash verification did not pass.',
            output: { file, verification, artifact },
            externalState: 'not_attempted',
          };
        }
        return {
          status: 'completed',
          output: { file, verification, artifact },
          externalState: 'not_attempted',
        };
      } catch (error) {
        return failure(error);
      }
    },
  };

  const fileList: ExecutionAdapter = {
    capabilityId: 'development.file.list',
    description: 'List files in a development workspace.',
    risk: 'low',
    timeoutMs: 10_000,
    inputSchema: '{ workspaceId | workspaceName }',
    outputSchema: 'FileRecord[]',
    approvalPolicy: 'none',
    async execute(context) {
      try {
        const workspaceId = await workspaceIdFor(service, context.ownerId, context.input);
        const files = await service.listFiles(context.ownerId, workspaceId);
        return { status: 'completed', output: { files }, externalState: 'not_attempted' };
      } catch (error) {
        return failure(error);
      }
    },
  };

  const fileRevisions: ExecutionAdapter = {
    capabilityId: 'development.file.revisions',
    description: 'List recorded revisions for a workspace file.',
    risk: 'low',
    timeoutMs: 10_000,
    inputSchema: '{ workspaceId | workspaceName, path }',
    outputSchema: 'FileRevision[]',
    approvalPolicy: 'none',
    async execute(context) {
      try {
        const workspaceId = await workspaceIdFor(service, context.ownerId, context.input);
        const revisions = await service.listRevisions(
          context.ownerId,
          workspaceId,
          text(context.input, 'path') ?? '',
        );
        return { status: 'completed', output: { revisions }, externalState: 'not_attempted' };
      } catch (error) {
        return failure(error);
      }
    },
  };

  const commandRun: ExecutionAdapter = {
    capabilityId: 'development.command.run',
    description: 'Run one allowlisted development command in an isolated Docker workspace.',
    risk: 'high',
    timeoutMs: 300_000,
    inputSchema: '{ workspaceId | workspaceName, commandId }',
    outputSchema: 'ProcessRecord and execution verification',
    approvalPolicy: 'task',
    async execute(context) {
      try {
        const workspaceId = await workspaceIdFor(service, context.ownerId, context.input);
        const process = await service.runCommand(context.ownerId, workspaceId, {
          commandId: text(context.input, 'commandId') ?? '',
          planId: context.planId,
          taskId: context.taskId,
          idempotencyKey: context.idempotencyKey,
          correlationId: context.correlationId,
        });
        const verification = verifyProcess(process);
        if (process.status === 'blocked') {
          return {
            status: 'blocked',
            errorCode: process.errorCode ?? 'sandbox_unavailable',
            detail: process.errorDetail ?? 'The isolated command runner is unavailable.',
            output: { process, verification },
            externalState: 'not_attempted',
          };
        }
        if (process.status !== 'completed') {
          return {
            status: 'failed',
            errorCode: process.errorCode ?? 'process_failed',
            detail: process.errorDetail ?? 'The isolated command did not complete successfully.',
            output: { process, verification },
            externalState: 'not_attempted',
          };
        }
        return {
          status: 'completed',
          output: { process, verification },
          externalState: 'not_attempted',
        };
      } catch (error) {
        return failure(error);
      }
    },
  };

  const processInspect: ExecutionAdapter = {
    capabilityId: 'development.process.inspect',
    description: 'Inspect a persisted development process and its bounded output.',
    risk: 'low',
    timeoutMs: 10_000,
    inputSchema: '{ processId }',
    outputSchema: 'ProcessRecord',
    approvalPolicy: 'none',
    async execute(context) {
      try {
        const processId = text(context.input, 'processId');
        if (!processId) throw new ValidationError('A process id is required.');
        const process = await service.inspectProcess(context.ownerId, processId);
        if (!process) throw new NotFoundError('Process not found.');
        return { status: 'completed', output: process, externalState: 'not_attempted' };
      } catch (error) {
        return failure(error);
      }
    },
  };

  const processCancel: ExecutionAdapter = {
    capabilityId: 'development.process.cancel',
    description: 'Cancel a running development process.',
    risk: 'medium',
    timeoutMs: 15_000,
    inputSchema: '{ processId }',
    outputSchema: 'ProcessRecord',
    approvalPolicy: 'task',
    async execute(context) {
      try {
        const processId = text(context.input, 'processId');
        if (!processId) throw new ValidationError('A process id is required.');
        const process = await service.cancelProcess(context.ownerId, processId);
        return { status: 'completed', output: process, externalState: 'not_attempted' };
      } catch (error) {
        return failure(error);
      }
    },
  };

  const artifactInspect: ExecutionAdapter = {
    capabilityId: 'development.artifact.inspect',
    description: 'Inspect an owner-scoped development artifact and verify its integrity.',
    risk: 'low',
    timeoutMs: 10_000,
    inputSchema: '{ artifactId }',
    outputSchema: 'ArtifactRecord and verification result',
    approvalPolicy: 'none',
    async execute(context) {
      try {
        const artifactId = text(context.input, 'artifactId');
        if (!artifactId) throw new ValidationError('An artifact id is required.');
        const verified = await verifyArtifact(service, context.ownerId, artifactId);
        return {
          status: verified.result.status === 'passed' ? 'completed' : 'failed',
          output: verified,
          errorCode: verified.result.status === 'passed' ? undefined : 'verification_failed',
          detail:
            verified.result.status === 'passed'
              ? undefined
              : 'Artifact integrity verification did not pass.',
          externalState: 'not_attempted',
        };
      } catch (error) {
        return failure(error);
      }
    },
  };

  return [
    workspaceCreate,
    workspaceInspect,
    workspaceClose,
    fileCreate,
    fileRead,
    fileEdit,
    fileList,
    fileRevisions,
    commandRun,
    processInspect,
    processCancel,
    artifactInspect,
  ];
}
