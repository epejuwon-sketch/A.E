import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { DatabaseSync } from 'node:sqlite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { openDatabase, runMigrations } from '@/lib/db';
import { DockerCommandRunner } from '@/lib/modules/development/commands/runner';
import { createDevelopmentEnvironment } from '@/lib/modules/development/environment/status';
import { DockerPreviewProvider } from '@/lib/modules/development/preview/docker-provider';
import { createSqlitePreviewRepository } from '@/lib/modules/development/preview/repository';
import { createPreviewService } from '@/lib/modules/development/preview/service';
import { requestPreviewSocket } from '@/lib/modules/development/preview/health';
import { createSqliteDevelopmentRepository } from '@/lib/modules/development/sqlite-repository';
import { createDevelopmentService } from '@/lib/modules/development/workspace/service';
import { resetEnvCache } from '@/lib/platform/env';

const enabled = process.env.A_E_PREVIEW_DOCKER_TEST === '1';
const integration = enabled ? describe : describe.skip;

integration('Docker preview runtime integration', () => {
  let db: DatabaseSync;
  let workspacesRoot: string;
  let previewsRoot: string;
  let service: ReturnType<typeof createPreviewService>;
  let workspaceId: string;

  beforeAll(async () => {
    process.env.A_E_DEVELOPMENT_DOCKER_HOST =
      process.env.A_E_DEVELOPMENT_DOCKER_HOST ?? 'unix:///tmp/ae-docker.sock';
    process.env.A_E_DEVELOPMENT_IMAGE = process.env.A_E_DEVELOPMENT_IMAGE ?? 'node:24-alpine';
    process.env.A_E_PREVIEW_PROVIDER = 'docker';
    process.env.A_E_PREVIEW_MEMORY_MB = '128';
    process.env.A_E_PREVIEW_CPUS = '0.5';
    process.env.A_E_PREVIEW_PIDS_LIMIT = '64';
    process.env.A_E_PREVIEW_DISK_MB = '64';
    process.env.A_E_PREVIEW_TTL_MINUTES = '5';
    process.env.A_E_PREVIEW_STARTUP_TIMEOUT_MS = '20000';
    process.env.A_E_PREVIEW_HEALTH_TIMEOUT_MS = '5000';
    process.env.APP_URL = 'http://127.0.0.1:3000';
    workspacesRoot = await mkdtemp(path.join(tmpdir(), 'ae-preview-workspaces-'));
    previewsRoot = await mkdtemp(path.join(tmpdir(), 'ae-preview-root-'));
    process.env.A_E_WORKSPACES_ROOT = workspacesRoot;
    process.env.A_E_PREVIEW_ROOT = previewsRoot;
    resetEnvCache();
    db = openDatabase(':memory:');
    runMigrations(db);
    const developmentRepository = createSqliteDevelopmentRepository({ db });
    const runner = new DockerCommandRunner();
    const environment = createDevelopmentEnvironment({
      repository: developmentRepository,
      runner,
      preview: {
        status: () =>
          Promise.resolve({
            state: 'ready',
            provider: 'docker',
            detail: 'test preview',
            url: null,
          }),
      },
    });
    const development = createDevelopmentService({
      repository: developmentRepository,
      environment,
      runner,
    });
    service = createPreviewService({
      repository: createSqlitePreviewRepository({ db }),
      provider: new DockerPreviewProvider('docker'),
      development,
      environment,
    });
    const workspace = await development.createWorkspace('preview-owner', {
      name: 'Static smoke test',
      projectType: 'website',
    });
    workspaceId = workspace.id;
    await development.createFile('preview-owner', workspace.id, {
      path: 'index.html',
      content:
        '<!doctype html><html><head><title>Preview smoke</title></head><body><h1>Isolated preview works</h1></body></html>',
    });
  });

  afterAll(async () => {
    await rm(workspacesRoot, { recursive: true, force: true });
    await rm(previewsRoot, { recursive: true, force: true });
    db?.close();
  });

  it('starts a real isolated runtime, serves the page over its socket and cleans up', async () => {
    const created = await service.create('preview-owner', {
      workspaceId,
      idempotencyKey: 'preview-smoke-1',
    });
    expect(created.preview.state).toBe('healthy');
    expect(created.preview.healthStatus).toBe('healthy');
    expect(created.previewUrl).toContain('/api/preview/');
    expect(created.token).toMatch(/^[A-Za-z0-9_-]{43}$/);

    const response = await requestPreviewSocket({
      socketPath: service.socketPathFor(created.preview),
      path: '/',
      timeoutMs: 5_000,
    });
    expect(response.status).toBe(200);
    expect(response.body.toString('utf8')).toContain('Isolated preview works');

    const detail = await service.get('preview-owner', created.preview.id);
    expect(detail.healthChecks[0]?.state).toBe('healthy');

    await service.stop('preview-owner', created.preview.id);
    await expect(service.authorizePublic(created.token)).rejects.toThrow();
  }, 60_000);
});
