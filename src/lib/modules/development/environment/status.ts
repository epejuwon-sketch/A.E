import { createHash } from 'node:crypto';
import path from 'node:path';

import { getServerEnv } from '@/lib/platform/env';

import { getCommandRunner, type CommandRunner } from '../commands/runner';
import type { PreviewStatus } from '../types';
import { getPreviewProvider } from '../preview/provider';
import { getDevelopmentRepository } from '../sqlite-repository';
import type { DevelopmentRepository, DevelopmentStatus, WorkspaceLimits } from '../types';

export interface DevelopmentEnvironmentOptions {
  repository?: DevelopmentRepository;
  runner?: CommandRunner;
  preview?: { status(): Promise<PreviewStatus> };
  now?: () => Date;
}

export interface DevelopmentEnvironment {
  status(): Promise<DevelopmentStatus>;
  limits(): WorkspaceLimits;
  workspaceRoot(ownerId: string, workspaceId: string): string;
}

function ownerDirectory(ownerId: string): string {
  return createHash('sha256').update(ownerId).digest('hex').slice(0, 24);
}

export function createDevelopmentEnvironment(
  options: DevelopmentEnvironmentOptions = {},
): DevelopmentEnvironment {
  const repository = options.repository ?? getDevelopmentRepository();
  const runner = options.runner ?? getCommandRunner();
  const previewProvider = options.preview ?? getPreviewProvider();
  const env = getServerEnv();
  const root = path.resolve(env.A_E_WORKSPACES_ROOT);
  const limits: WorkspaceLimits = {
    storageLimitBytes: env.A_E_WORKSPACE_STORAGE_LIMIT_BYTES,
    fileLimit: env.A_E_WORKSPACE_FILE_LIMIT,
    fileSizeLimitBytes: env.A_E_WORKSPACE_FILE_SIZE_LIMIT_BYTES,
  };

  return {
    async status(): Promise<DevelopmentStatus> {
      const [storage, commandRunner] = await Promise.all([repository.describe(), runner.status()]);
      const rawPreview = await previewProvider.status();
      const preview: PreviewStatus = {
        state: rawPreview.state,
        provider: rawPreview.provider,
        detail: rawPreview.detail,
        url: 'url' in rawPreview ? rawPreview.url : null,
        ...('capabilities' in rawPreview && rawPreview.capabilities
          ? { capabilities: rawPreview.capabilities }
          : {}),
      };
      const state =
        storage.state !== 'ready'
          ? 'unavailable'
          : commandRunner.state === 'ready'
            ? 'ready'
            : 'degraded';
      return {
        state,
        detail:
          state === 'ready'
            ? 'Development workspaces and isolated command execution are available.'
            : state === 'degraded'
              ? 'Workspace file operations are available, but isolated command execution is blocked.'
              : 'Development storage is unavailable.',
        storage,
        commandRunner,
        preview,
        limits,
        executionAdapters: 21,
      };
    },
    limits() {
      return { ...limits };
    },
    workspaceRoot(ownerId: string, workspaceId: string): string {
      return path.join(root, ownerDirectory(ownerId), workspaceId);
    },
  };
}

let environment: DevelopmentEnvironment | null = null;

export function getDevelopmentEnvironment(): DevelopmentEnvironment {
  environment ??= createDevelopmentEnvironment();
  return environment;
}

export function resetDevelopmentEnvironmentForTests(): void {
  environment = null;
}
