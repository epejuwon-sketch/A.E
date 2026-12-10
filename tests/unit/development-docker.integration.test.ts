import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { DockerCommandRunner } from '@/lib/modules/development/commands/runner';
import { resetEnvCache } from '@/lib/platform/env';

const dockerHost = process.env.A_E_DEVELOPMENT_DOCKER_HOST;
const integration = dockerHost ? describe : describe.skip;

integration('Docker command runner integration', () => {
  let root: string;
  let runner: DockerCommandRunner;

  beforeAll(async () => {
    process.env.A_E_DEVELOPMENT_DOCKER_HOST = dockerHost;
    process.env.A_E_DEVELOPMENT_IMAGE ??= 'node:24-alpine';
    resetEnvCache();
    root = await mkdtemp(path.join(tmpdir(), 'ae-docker-workspace-'));
    runner = new DockerCommandRunner();
  });

  afterAll(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('reports a ready isolated runtime', async () => {
    const status = await runner.status();
    expect(status.state).toBe('ready');
    expect(status.isolation).toContain('network:none');
    expect(status.isolation).toContain('read-only-root');
  });

  it('runs node --version inside the workspace container', async () => {
    const running = await runner.start({
      processId: 'integration-process',
      workspaceRoot: root,
      executable: 'node',
      args: ['--version'],
      timeoutMs: 30_000,
      memoryMb: 128,
      cpuLimit: 0.5,
    });
    const result = await running.result;
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toMatch(/^v\d+\./);
    expect(result.timedOut).toBe(false);
  });
});
