/* eslint-disable @typescript-eslint/require-await -- test doubles are intentionally synchronous. */
import { describe, expect, it } from 'vitest';

import type { CommandRunner } from '@/lib/modules/development/commands/runner';
import { createDevelopmentEnvironment } from '@/lib/modules/development/environment/status';
import type { PreviewProvider } from '@/lib/modules/development/environment/preview';
import type {
  DevelopmentRepository,
  DevelopmentStorageStatus,
} from '@/lib/modules/development/types';

function repository(state: 'ready' | 'unavailable'): DevelopmentRepository {
  const description: DevelopmentStorageStatus = {
    state,
    detail: state === 'ready' ? 'ready' : 'unavailable',
    workspaceCount: 0,
    processCount: 0,
    artifactCount: 0,
  };
  return { describe: async () => description } as unknown as DevelopmentRepository;
}

function runner(state: 'ready' | 'blocked'): CommandRunner {
  return {
    status: async () => ({
      state,
      provider: 'docker',
      detail: state,
      image: 'node:test',
      network: 'none',
      isolation: ['docker'],
    }),
    start: async () => {
      throw new Error('not used');
    },
  };
}

const preview: PreviewProvider = {
  id: 'test-preview',
  status: async () => ({
    state: 'unavailable',
    provider: 'none',
    detail: 'No preview runtime is configured.',
    url: null,
  }),
  create: async () => {
    throw new Error('not used');
  },
  verify: async () => false,
  destroy: async () => undefined,
};

describe('development environment status', () => {
  it('reports ready only when storage and the command runner are ready', async () => {
    const environment = createDevelopmentEnvironment({
      repository: repository('ready'),
      runner: runner('ready'),
      preview,
    });
    const status = await environment.status();
    expect(status.state).toBe('ready');
    expect(status.executionAdapters).toBe(21);
    expect(status.preview.state).toBe('unavailable');
  });

  it('reports degraded when Docker is blocked', async () => {
    const environment = createDevelopmentEnvironment({
      repository: repository('ready'),
      runner: runner('blocked'),
      preview,
    });
    const status = await environment.status();
    expect(status.state).toBe('degraded');
    expect(status.commandRunner.state).toBe('blocked');
    expect(status.detail).toMatch(/file operations are available/i);
  });

  it('reports unavailable when workspace storage is missing', async () => {
    const environment = createDevelopmentEnvironment({
      repository: repository('unavailable'),
      runner: runner('ready'),
      preview,
    });
    const status = await environment.status();
    expect(status.state).toBe('unavailable');
    expect(status.storage.state).toBe('unavailable');
  });

  it('derives owner directories without exposing the owner id', () => {
    const environment = createDevelopmentEnvironment({
      repository: repository('ready'),
      runner: runner('ready'),
      preview,
    });
    const root = environment.workspaceRoot('owner-secret-name', 'workspace-1');
    expect(root).toContain('workspace-1');
    expect(root).not.toContain('owner-secret-name');
  });
});
