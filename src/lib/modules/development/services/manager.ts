import { randomUUID } from 'node:crypto';
import path from 'node:path';

import { getServerEnv } from '@/lib/platform/env';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/platform/errors';
import { logger } from '@/lib/platform/logger';
import { waterflow, type WaterflowBus } from '@/lib/modules/waterflow/bus';
import { createEnvelope, WATERFLOW_TOPICS } from '@/lib/modules/waterflow/events';

import { frameworkById } from '../frameworks/registry';
import { getDevelopmentEnvironment, type DevelopmentEnvironment } from '../environment/status';
import { getProjectRepository, type ProjectRepository } from '../projects/repository';
import type {
  ServiceCreateInput,
  ServiceHealthRecord,
  ServiceRecord,
  WorkspaceDatabaseRecord,
} from '../projects/types';
import { getDevelopmentService, type DevelopmentService } from '../workspace/service';
import { getServiceRuntime, type DockerServiceRuntime } from './docker-runtime';

export interface ServiceManager {
  create(ownerId: string, input: ServiceCreateInput): Promise<ServiceRecord>;
  list(ownerId: string, workspaceId: string): Promise<ServiceRecord[]>;
  get(ownerId: string, serviceId: string): Promise<ServiceRecord | null>;
  start(ownerId: string, serviceId: string): Promise<ServiceRecord>;
  stop(ownerId: string, serviceId: string): Promise<ServiceRecord>;
  restart(ownerId: string, serviceId: string): Promise<ServiceRecord>;
  health(
    ownerId: string,
    serviceId: string,
  ): Promise<{ service: ServiceRecord; health: ServiceHealthRecord }>;
  inspect(
    ownerId: string,
    serviceId: string,
  ): Promise<{ service: ServiceRecord; running: boolean; detail: string }>;
  logs(
    ownerId: string,
    serviceId: string,
    limit?: number,
  ): Promise<{ service: ServiceRecord; logs: string }>;
  serviceForPreview(
    ownerId: string,
    workspaceId: string,
    serviceId: string,
  ): Promise<{ service: ServiceRecord; socketPath: string }>;
}

export interface ServiceManagerOptions {
  repository?: ProjectRepository;
  runtime?: DockerServiceRuntime;
  development?: DevelopmentService;
  environment?: DevelopmentEnvironment;
  bus?: WaterflowBus;
  now?: () => Date;
}

function sanitizeName(value: string): string {
  const name = value.trim();
  if (!name || name.length > 80 || /[\n\r]/.test(name)) {
    throw new ValidationError('A service name between 1 and 80 characters is required.');
  }
  return name;
}

function sanitizeProjectPath(value: string): string {
  const normalized = value.trim().replaceAll('\\', '/');
  if (normalized === '.') return normalized;
  if (
    !normalized ||
    normalized.length > 200 ||
    normalized.startsWith('/') ||
    normalized.split('/').some((part) => part === '..' || part === '.' || part.length === 0)
  ) {
    throw new ValidationError('The service project path is not safe.');
  }
  return normalized;
}

function serviceSocketDir(serviceId: string): string {
  const env = getServerEnv();
  return path.join(path.resolve(env.A_E_PREVIEW_ROOT), 'services', serviceId);
}

export function createServiceManager(options: ServiceManagerOptions = {}): ServiceManager {
  const repository = options.repository ?? getProjectRepository();
  const runtime = options.runtime ?? getServiceRuntime();
  const development = options.development ?? getDevelopmentService();
  const environment = options.environment ?? getDevelopmentEnvironment();
  const bus = options.bus ?? waterflow;
  const now = options.now ?? (() => new Date());

  function publish(
    topic: (typeof WATERFLOW_TOPICS)[keyof typeof WATERFLOW_TOPICS],
    payload: Record<string, unknown>,
  ): void {
    void bus.publish(createEnvelope(topic, 'development.services', payload));
  }

  async function requireService(ownerId: string, serviceId: string): Promise<ServiceRecord> {
    const service = await repository.getService(ownerId, serviceId);
    if (!service) throw new NotFoundError('Service not found.');
    return service;
  }

  async function databaseFor(
    ownerId: string,
    workspaceId: string,
  ): Promise<WorkspaceDatabaseRecord | null> {
    return repository.getDatabase(ownerId, workspaceId, 'sqlite');
  }

  return {
    async create(ownerId, input): Promise<ServiceRecord> {
      const workspace = await development.getWorkspace(ownerId, input.workspaceId);
      if (!workspace) throw new NotFoundError('Workspace not found.');
      if (workspace.status !== 'active') {
        throw new ConflictError('The workspace is not active.');
      }
      const framework = frameworkById(input.frameworkId);
      if (!framework || framework.status !== 'supported') {
        throw new ValidationError('The service framework is not supported.');
      }
      if (!framework.startCommand || framework.previewStrategy !== 'service') {
        throw new ValidationError(
          'That framework does not provide a supported isolated service runtime.',
        );
      }
      const startCommandId = input.startCommandId ?? framework.startCommand.id;
      if (startCommandId !== framework.startCommand.id) {
        throw new ValidationError('The service start command is not approved for this framework.');
      }
      const existing = (await repository.listServices(ownerId, input.workspaceId)).find(
        (service) => service.name.toLowerCase() === input.name.trim().toLowerCase(),
      );
      if (existing)
        throw new ConflictError('A service with that name already exists in this workspace.');
      const timestamp = now().toISOString();
      const expiresAt = new Date(
        now().getTime() + getServerEnv().A_E_SERVICE_TTL_MINUTES * 60_000,
      ).toISOString();
      const id = randomUUID();
      const service = await repository.createService({
        id,
        ownerId,
        workspaceId: workspace.id,
        name: sanitizeName(input.name),
        serviceType: input.serviceType,
        frameworkId: framework.id,
        projectPath: sanitizeProjectPath(input.projectPath ?? '.'),
        startCommandId,
        socketPath: path.join(serviceSocketDir(id), 'service.sock'),
        internalPort: null,
        state: 'created',
        healthStatus: 'pending',
        runtimeIdentifier: null,
        resourceLimits: { ...framework.resourceLimits },
        dependencies: input.dependencies ?? [],
        failureReason: null,
        createdAt: timestamp,
        updatedAt: timestamp,
        lastActivityAt: timestamp,
        startedAt: null,
        stoppedAt: null,
        expiresAt,
      });
      await development.audit(ownerId, workspace.id, 'development.service.created', 'completed', {
        serviceId: service.id,
        frameworkId: framework.id,
      });
      publish(WATERFLOW_TOPICS.developmentServiceCreated, {
        workspaceId: workspace.id,
        serviceId: service.id,
        frameworkId: framework.id,
      });
      return service;
    },

    async list(ownerId, workspaceId) {
      const workspace = await development.getWorkspace(ownerId, workspaceId);
      if (!workspace) throw new NotFoundError('Workspace not found.');
      return repository.listServices(ownerId, workspaceId);
    },

    async get(ownerId, serviceId) {
      return repository.getService(ownerId, serviceId);
    },

    async start(ownerId, serviceId): Promise<ServiceRecord> {
      const service = await requireService(ownerId, serviceId);
      if (!['created', 'stopped', 'failed', 'blocked'].includes(service.state)) {
        throw new ConflictError('The service cannot be started from its current state.');
      }
      const framework = frameworkById(service.frameworkId);
      if (!framework?.startCommand) {
        throw new ValidationError('The framework start command is no longer supported.');
      }
      const workspace = await development.getWorkspace(ownerId, service.workspaceId);
      if (!workspace) throw new NotFoundError('Workspace not found.');
      const starting = await repository.updateService(ownerId, service.id, {
        state: 'starting',
        healthStatus: 'pending',
        failureReason: null,
        stoppedAt: null,
      });
      if (!starting) throw new Error('The service could not be updated.');
      publish(WATERFLOW_TOPICS.developmentServiceStarted, {
        workspaceId: service.workspaceId,
        serviceId: service.id,
      });
      const database = await databaseFor(ownerId, service.workspaceId);
      const started = await runtime.start({
        service,
        workspaceRoot: environment.workspaceRoot(ownerId, workspace.id),
        socketDir: path.dirname(service.socketPath ?? serviceSocketDir(service.id)),
        executable: framework.startCommand.executable,
        args: framework.startCommand.args,
        databasePath: database?.state === 'ready' ? database.relativePath : null,
      });
      if (!started.running) {
        const failed = await repository.updateService(ownerId, service.id, {
          state: 'failed',
          healthStatus: 'unavailable',
          failureReason: started.detail,
          stoppedAt: now().toISOString(),
        });
        publish(WATERFLOW_TOPICS.developmentServiceFailed, {
          workspaceId: service.workspaceId,
          serviceId: service.id,
          reason: started.detail.slice(0, 500),
        });
        await development.audit(
          ownerId,
          service.workspaceId,
          'development.service.failed',
          'failed',
          {
            serviceId: service.id,
            detail: started.detail,
          },
        );
        return failed ?? starting;
      }
      const health = await runtime.health(
        { ...service, socketPath: service.socketPath },
        getServerEnv().A_E_DEVELOPMENT_SERVICE_TIMEOUT_MS,
      );
      const timestamp = now().toISOString();
      const healthRecord = await repository.createServiceHealth({
        id: randomUUID(),
        ownerId,
        serviceId: service.id,
        checkedAt: timestamp,
        state: health.state,
        httpStatus: health.httpStatus,
        latencyMs: health.latencyMs,
        detail: health.detail,
      });
      if (health.state !== 'healthy') {
        await runtime.stop(service.id);
        const failed = await repository.updateService(ownerId, service.id, {
          state: 'unhealthy',
          healthStatus: health.state,
          failureReason: health.detail,
          stoppedAt: timestamp,
        });
        await development.audit(
          ownerId,
          service.workspaceId,
          'development.service.unhealthy',
          'failed',
          {
            serviceId: service.id,
            detail: health.detail,
          },
        );
        publish(WATERFLOW_TOPICS.developmentServiceFailed, {
          workspaceId: service.workspaceId,
          serviceId: service.id,
          reason: health.detail.slice(0, 500),
        });
        return failed ?? starting;
      }
      const healthy = await repository.updateService(ownerId, service.id, {
        state: 'healthy',
        healthStatus: 'healthy',
        runtimeIdentifier: `docker:${service.id}`,
        startedAt: timestamp,
        lastActivityAt: timestamp,
        failureReason: null,
      });
      await development.audit(
        ownerId,
        service.workspaceId,
        'development.service.healthy',
        'completed',
        {
          serviceId: service.id,
          healthId: healthRecord.id,
        },
      );
      publish(WATERFLOW_TOPICS.developmentServiceHealthy, {
        workspaceId: service.workspaceId,
        serviceId: service.id,
      });
      return healthy ?? starting;
    },

    async stop(ownerId, serviceId): Promise<ServiceRecord> {
      const service = await requireService(ownerId, serviceId);
      await repository.updateService(ownerId, service.id, { state: 'stopping' });
      await runtime.stop(service.id);
      const stopped = await repository.updateService(ownerId, service.id, {
        state: 'stopped',
        healthStatus: 'unavailable',
        stoppedAt: now().toISOString(),
        failureReason: null,
      });
      await development.audit(
        ownerId,
        service.workspaceId,
        'development.service.stopped',
        'completed',
        {
          serviceId: service.id,
        },
      );
      publish(WATERFLOW_TOPICS.developmentServiceStopped, {
        workspaceId: service.workspaceId,
        serviceId: service.id,
      });
      return stopped ?? service;
    },

    async restart(ownerId, serviceId): Promise<ServiceRecord> {
      const service = await requireService(ownerId, serviceId);
      if (['running', 'healthy', 'starting', 'unhealthy'].includes(service.state)) {
        await this.stop(ownerId, serviceId);
      }
      return this.start(ownerId, serviceId);
    },

    async health(ownerId, serviceId) {
      const service = await requireService(ownerId, serviceId);
      const health = await runtime.health(
        service,
        getServerEnv().A_E_DEVELOPMENT_SERVICE_TIMEOUT_MS,
      );
      const timestamp = now().toISOString();
      const record = await repository.createServiceHealth({
        id: randomUUID(),
        ownerId,
        serviceId: service.id,
        checkedAt: timestamp,
        state: health.state,
        httpStatus: health.httpStatus,
        latencyMs: health.latencyMs,
        detail: health.detail,
      });
      const updated = await repository.updateService(ownerId, service.id, {
        healthStatus: health.state,
        state: health.state === 'healthy' ? 'healthy' : 'unhealthy',
        lastActivityAt: timestamp,
      });
      return { service: updated ?? service, health: record };
    },

    async inspect(ownerId, serviceId) {
      const service = await requireService(ownerId, serviceId);
      const inspected = await runtime.inspect(service.id);
      if (!inspected.running && ['running', 'healthy', 'unhealthy'].includes(service.state)) {
        const failed = await repository.updateService(ownerId, service.id, {
          state: 'failed',
          healthStatus: 'unavailable',
          failureReason: inspected.detail,
        });
        return { service: failed ?? service, running: false, detail: inspected.detail };
      }
      return { service, running: inspected.running, detail: inspected.detail };
    },

    async logs(ownerId, serviceId, limit = 200) {
      const service = await requireService(ownerId, serviceId);
      return { service, logs: await runtime.logs(service.id, limit) };
    },

    async serviceForPreview(ownerId, workspaceId, serviceId) {
      const service = await requireService(ownerId, serviceId);
      if (service.workspaceId !== workspaceId) {
        throw new NotFoundError('Service not found in this workspace.');
      }
      if (!service.socketPath || !['running', 'healthy'].includes(service.state)) {
        throw new ConflictError('The service is not running and cannot be attached to a preview.');
      }
      return { service, socketPath: service.socketPath };
    },
  };
}

let manager: ServiceManager | null = null;

export function getServiceManager(): ServiceManager {
  manager ??= createServiceManager();
  return manager;
}

export function resetServiceManagerForTests(): void {
  manager = null;
}

export function logServiceError(error: unknown): void {
  logger.warn('development.service.error', {
    detail: error instanceof Error ? error.message : 'unknown service error',
  });
}
