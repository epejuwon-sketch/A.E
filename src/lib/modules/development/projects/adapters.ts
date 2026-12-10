import { ConflictError, NotFoundError, ValidationError } from '@/lib/platform/errors';

import type { ExecutionAdapter, ExecutionAdapterResult } from '@/lib/modules/planning/execution';

import { getProjectService, type ProjectService } from './service';
import { getDevelopmentService, type DevelopmentService } from '../workspace/service';

function text(input: Record<string, unknown>, key: string): string | null {
  const value = input[key];
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
}

function workspaceId(input: Record<string, unknown>): string {
  const value = text(input, 'workspaceId');
  if (!value) throw new ValidationError('A development workspace is required.');
  return value;
}

function failure(error: unknown): ExecutionAdapterResult {
  if (
    error instanceof ValidationError ||
    error instanceof ConflictError ||
    error instanceof NotFoundError
  ) {
    return {
      status: 'blocked',
      errorCode: 'development_project_request_rejected',
      detail: error.message,
      externalState: 'not_attempted',
    };
  }
  return {
    status: 'failed',
    errorCode: 'development_project_adapter_error',
    detail: error instanceof Error ? error.message : 'The development project adapter failed.',
    externalState: 'unknown',
  };
}

export interface ProjectAdapterOptions {
  projects?: ProjectService;
  development?: DevelopmentService;
}

export function createProjectAdapters(options: ProjectAdapterOptions = {}): ExecutionAdapter[] {
  const projects = options.projects ?? getProjectService();
  const development = options.development ?? getDevelopmentService();

  const detect: ExecutionAdapter = {
    capabilityId: 'development.framework.detect',
    description: 'Inspect a workspace and detect only registry-supported frameworks.',
    risk: 'low',
    timeoutMs: 15_000,
    inputSchema: '{ workspaceId }',
    outputSchema: 'ProjectInspection',
    approvalPolicy: 'none',
    async execute(context) {
      try {
        return {
          status: 'completed',
          output: await projects.inspect(context.ownerId, workspaceId(context.input)),
          externalState: 'not_attempted',
        };
      } catch (error) {
        return failure(error);
      }
    },
  };

  const inspect: ExecutionAdapter = { ...detect, capabilityId: 'development.framework.inspect' };

  const scaffold: ExecutionAdapter = {
    capabilityId: 'development.project.scaffold',
    description: 'Create a supported project template in an empty workspace.',
    risk: 'medium',
    timeoutMs: 60_000,
    inputSchema: '{ workspaceId, templateId }',
    outputSchema: 'Scaffold result',
    approvalPolicy: 'none',
    async execute(context) {
      try {
        const templateId = text(context.input, 'templateId');
        if (!templateId) throw new ValidationError('A supported templateId is required.');
        return {
          status: 'completed',
          output: await projects.scaffold(
            context.ownerId,
            workspaceId(context.input),
            templateId,
            context.taskId,
          ),
          externalState: 'confirmed',
        };
      } catch (error) {
        return failure(error);
      }
    },
  };

  const dependencyPlan: ExecutionAdapter = {
    capabilityId: 'development.dependency.plan',
    description: 'Create an explicit dependency installation plan.',
    risk: 'medium',
    timeoutMs: 15_000,
    inputSchema: '{ workspaceId }',
    outputSchema: 'DependencyInstallRecord',
    approvalPolicy: 'none',
    async execute(context) {
      try {
        return {
          status: 'completed',
          output: await projects.planDependencies(
            context.ownerId,
            workspaceId(context.input),
            text(context.input, 'projectPath'),
          ),
          externalState: 'not_attempted',
        };
      } catch (error) {
        return failure(error);
      }
    },
  };

  const dependencyInstall: ExecutionAdapter = {
    capabilityId: 'development.dependency.install',
    description: 'Install dependencies only after explicit approval and confirmation.',
    risk: 'high',
    timeoutMs: 240_000,
    inputSchema: '{ workspaceId, confirm: true, planId? }',
    outputSchema: 'DependencyInstallRecord',
    approvalPolicy: 'task',
    async execute(context) {
      try {
        if (context.input.confirm !== true) {
          throw new ValidationError('Dependency installation requires confirm: true.');
        }
        const result = await projects.installDependencies(
          context.ownerId,
          workspaceId(context.input),
          {
            planId: text(context.input, 'planId'),
            confirm: true,
            projectPath: text(context.input, 'projectPath'),
          },
        );
        return {
          status: result.status === 'completed' ? 'completed' : 'blocked',
          output: result,
          detail: result.errorDetail ?? 'Dependency installation finished.',
          externalState: result.status === 'completed' ? 'confirmed' : 'unknown',
        };
      } catch (error) {
        return failure(error);
      }
    },
  };

  const serviceCreate: ExecutionAdapter = {
    capabilityId: 'development.service.create',
    description: 'Create an isolated workspace service.',
    risk: 'medium',
    timeoutMs: 15_000,
    inputSchema: '{ workspaceId, name, frameworkId, projectPath? }',
    outputSchema: 'ServiceRecord',
    approvalPolicy: 'none',
    async execute(context) {
      try {
        const { getServiceManager } = await import('../services/manager');
        const name = text(context.input, 'name');
        const frameworkId = text(context.input, 'frameworkId');
        if (!name || !frameworkId) throw new ValidationError('name and frameworkId are required.');
        return {
          status: 'completed',
          output: await getServiceManager().create(context.ownerId, {
            workspaceId: workspaceId(context.input),
            name,
            frameworkId,
            serviceType: 'backend',
            projectPath: text(context.input, 'projectPath') ?? '.',
          }),
          externalState: 'confirmed',
        };
      } catch (error) {
        return failure(error);
      }
    },
  };

  const serviceStart: ExecutionAdapter = {
    capabilityId: 'development.service.start',
    description: 'Start an isolated service and record a real health check.',
    risk: 'medium',
    timeoutMs: 60_000,
    inputSchema: '{ serviceId }',
    outputSchema: 'ServiceRecord',
    approvalPolicy: 'none',
    async execute(context) {
      try {
        const serviceId = text(context.input, 'serviceId');
        if (!serviceId) throw new ValidationError('A serviceId is required.');
        const { getServiceManager } = await import('../services/manager');
        return {
          status: 'completed',
          output: await getServiceManager().start(context.ownerId, serviceId),
          externalState: 'confirmed',
        };
      } catch (error) {
        return failure(error);
      }
    },
  };

  const serviceInspect: ExecutionAdapter = {
    capabilityId: 'development.service.inspect',
    description: 'Inspect service container state and health.',
    risk: 'low',
    timeoutMs: 15_000,
    inputSchema: '{ serviceId }',
    outputSchema: 'Service inspection',
    approvalPolicy: 'none',
    async execute(context) {
      try {
        const serviceId = text(context.input, 'serviceId');
        if (!serviceId) throw new ValidationError('A serviceId is required.');
        const { getServiceManager } = await import('../services/manager');
        return {
          status: 'completed',
          output: await getServiceManager().inspect(context.ownerId, serviceId),
          externalState: 'not_attempted',
        };
      } catch (error) {
        return failure(error);
      }
    },
  };

  const serviceStop: ExecutionAdapter = {
    capabilityId: 'development.service.stop',
    description: 'Stop an isolated workspace service.',
    risk: 'low',
    timeoutMs: 20_000,
    inputSchema: '{ serviceId }',
    outputSchema: 'ServiceRecord',
    approvalPolicy: 'none',
    async execute(context) {
      try {
        const serviceId = text(context.input, 'serviceId');
        if (!serviceId) throw new ValidationError('A serviceId is required.');
        const { getServiceManager } = await import('../services/manager');
        return {
          status: 'completed',
          output: await getServiceManager().stop(context.ownerId, serviceId),
          externalState: 'confirmed',
        };
      } catch (error) {
        return failure(error);
      }
    },
  };

  const databaseCreate: ExecutionAdapter = {
    capabilityId: 'development.database.create',
    description: 'Create an isolated workspace SQLite database or report PostgreSQL unavailable.',
    risk: 'medium',
    timeoutMs: 15_000,
    inputSchema: '{ workspaceId, engine }',
    outputSchema: 'WorkspaceDatabaseRecord',
    approvalPolicy: 'none',
    async execute(context) {
      try {
        const engine = text(context.input, 'engine');
        if (engine !== 'sqlite' && engine !== 'postgres') {
          throw new ValidationError('engine must be sqlite or postgres.');
        }
        const database = await projects.createDatabase(
          context.ownerId,
          workspaceId(context.input),
          engine,
        );
        return {
          status: database.state === 'blocked' ? 'blocked' : 'completed',
          output: database,
          externalState: database.state === 'ready' ? 'confirmed' : 'not_attempted',
        };
      } catch (error) {
        return failure(error);
      }
    },
  };

  const databaseInspect: ExecutionAdapter = {
    capabilityId: 'development.database.inspect',
    description: 'Inspect workspace database records without credentials.',
    risk: 'low',
    timeoutMs: 10_000,
    inputSchema: '{ workspaceId }',
    outputSchema: 'WorkspaceDatabaseRecord[]',
    approvalPolicy: 'none',
    async execute(context) {
      try {
        return {
          status: 'completed',
          output: await projects.listDatabases(context.ownerId, workspaceId(context.input)),
          externalState: 'not_attempted',
        };
      } catch (error) {
        return failure(error);
      }
    },
  };

  const build: ExecutionAdapter = {
    capabilityId: 'development.project.build',
    description: 'Run the approved isolated framework build.',
    risk: 'medium',
    timeoutMs: 180_000,
    inputSchema: '{ workspaceId }',
    outputSchema: 'ProcessRecord',
    approvalPolicy: 'none',
    async execute(context) {
      try {
        const process = await projects.runBuild(
          context.ownerId,
          workspaceId(context.input),
          text(context.input, 'projectPath'),
        );
        return {
          status: process.status === 'completed' ? 'completed' : 'failed',
          output: process,
          detail: process.errorDetail ?? undefined,
          externalState: 'confirmed',
        };
      } catch (error) {
        return failure(error);
      }
    },
  };

  const test: ExecutionAdapter = {
    capabilityId: 'development.project.test',
    description: 'Run the approved isolated project tests and record real counts.',
    risk: 'medium',
    timeoutMs: 180_000,
    inputSchema: '{ workspaceId }',
    outputSchema: 'ProcessRecord and TestRunRecord',
    approvalPolicy: 'none',
    async execute(context) {
      try {
        const result = await projects.runTests(
          context.ownerId,
          workspaceId(context.input),
          text(context.input, 'projectPath'),
        );
        return {
          status: result.testRun.status === 'passed' ? 'completed' : 'failed',
          output: result,
          externalState: 'confirmed',
        };
      } catch (error) {
        return failure(error);
      }
    },
  };

  const debug: ExecutionAdapter = {
    capabilityId: 'development.project.debug',
    description: 'Collect deterministic failure evidence and optionally ask Gemini for analysis.',
    risk: 'low',
    timeoutMs: 30_000,
    inputSchema: '{ workspaceId, processId?, serviceId?, analyze? }',
    outputSchema: 'DebugReportRecord',
    approvalPolicy: 'none',
    async execute(context) {
      try {
        return {
          status: 'completed',
          output: await projects.diagnose(context.ownerId, workspaceId(context.input), {
            processId: text(context.input, 'processId'),
            serviceId: text(context.input, 'serviceId'),
            analyze: context.input.analyze === true,
          }),
          externalState: 'not_attempted',
        };
      } catch (error) {
        return failure(error);
      }
    },
  };

  const repair: ExecutionAdapter = {
    capabilityId: 'development.project.repair',
    description:
      'Apply a supplied correction after task approval, then rebuild and retest with preserved revisions.',
    risk: 'high',
    timeoutMs: 240_000,
    inputSchema: '{ workspaceId, path, content, expectedHash, reportId? }',
    outputSchema: 'Repair result',
    approvalPolicy: 'task',
    async execute(context) {
      try {
        const path = text(context.input, 'path');
        const content = text(context.input, 'content');
        const expectedHash = text(context.input, 'expectedHash');
        if (!path || content === null || !expectedHash) {
          throw new ValidationError('path, content and expectedHash are required for a repair.');
        }
        const workspaceIdValue = workspaceId(context.input);
        const file = await development.replaceFile(context.ownerId, workspaceIdValue, {
          path,
          content,
          expectedHash,
          taskId: context.taskId,
        });
        const build = await projects.runBuild(context.ownerId, workspaceIdValue);
        if (build.status !== 'completed') {
          return {
            status: 'failed',
            errorCode: 'repair_build_failed',
            detail:
              'The correction was written and a revision was preserved, but the rebuild failed.',
            output: { file, build, reportId: text(context.input, 'reportId') },
            externalState: 'confirmed',
          };
        }
        const tests = await projects.runTests(context.ownerId, workspaceIdValue);
        if (tests.testRun.status !== 'passed') {
          return {
            status: 'failed',
            errorCode: 'repair_test_failed',
            detail: 'The correction built, but the repeated test did not pass.',
            output: { file, build, tests, reportId: text(context.input, 'reportId') },
            externalState: 'confirmed',
          };
        }
        return {
          status: 'completed',
          output: { file, build, tests, reportId: text(context.input, 'reportId') },
          externalState: 'confirmed',
        };
      } catch (error) {
        return failure(error);
      }
    },
  };

  return [
    detect,
    inspect,
    scaffold,
    dependencyPlan,
    dependencyInstall,
    serviceCreate,
    serviceStart,
    serviceInspect,
    serviceStop,
    databaseCreate,
    databaseInspect,
    build,
    test,
    debug,
    repair,
  ];
}
