/* eslint-disable @typescript-eslint/require-await -- test doubles are intentionally synchronous. */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { openDatabase, runMigrations } from '@/lib/db';
import type { CommandRunner, RunningCommand } from '@/lib/modules/development/commands/runner';
import type { DevelopmentEnvironment } from '@/lib/modules/development/environment/status';
import { createSqliteProjectRepository } from '@/lib/modules/development/projects/repository';
import {
  countProjectTestOutput,
  createProjectService,
} from '@/lib/modules/development/projects/service';
import { createServiceManager } from '@/lib/modules/development/services/manager';
import type { DockerServiceRuntime } from '@/lib/modules/development/services/docker-runtime';
import { createSqliteDevelopmentRepository } from '@/lib/modules/development/sqlite-repository';
import { createDevelopmentService } from '@/lib/modules/development/workspace/service';

const OWNER = 'owner-a';

function environment(root: string): DevelopmentEnvironment {
  return {
    async status() {
      return {
        state: 'degraded',
        detail: 'Test environment.',
        storage: {
          state: 'ready',
          detail: 'ready',
          workspaceCount: 0,
          processCount: 0,
          artifactCount: 0,
        },
        commandRunner: {
          state: 'ready',
          provider: 'docker',
          detail: 'ready',
          image: 'node:test',
          network: 'none',
          isolation: ['docker'],
        },
        preview: { state: 'unavailable', provider: 'none', detail: 'none', url: null },
        limits: { storageLimitBytes: 1_000_000, fileLimit: 50, fileSizeLimitBytes: 100_000 },
        executionAdapters: 36,
      };
    },
    limits() {
      return { storageLimitBytes: 1_000_000, fileLimit: 50, fileSizeLimitBytes: 100_000 };
    },
    workspaceRoot(ownerId, workspaceId) {
      return path.join(root, ownerId, workspaceId);
    },
  };
}

function runner(output = '# tests 2\n# pass 2\n# fail 0\n'): CommandRunner {
  return {
    async status() {
      return {
        state: 'ready',
        provider: 'docker',
        detail: 'ready',
        image: 'node:test',
        network: 'none',
        isolation: ['docker'],
      };
    },
    async start(): Promise<RunningCommand> {
      return {
        result: Promise.resolve({
          stdout: output,
          stderr: '',
          stdoutTruncated: false,
          stderrTruncated: false,
          exitCode: 0,
          signal: null,
          timedOut: false,
          cancelled: false,
          errorCode: null,
          errorDetail: null,
        }),
        async cancel() {},
      };
    },
  };
}

describe('project service', () => {
  let db: DatabaseSync;
  let root: string;
  let development: ReturnType<typeof createDevelopmentService>;
  let projects: ReturnType<typeof createProjectService>;
  let workspaceId: string;

  beforeEach(async () => {
    db = openDatabase(':memory:');
    runMigrations(db);
    root = await mkdtemp(path.join(tmpdir(), 'ae-projects-'));
    development = createDevelopmentService({
      repository: createSqliteDevelopmentRepository({ db }),
      environment: environment(root),
      runner: runner(),
    });
    projects = createProjectService({
      development,
      repository: createSqliteProjectRepository({ db }),
      developmentRepository: createSqliteDevelopmentRepository({ db }),
      environment: environment(root),
    });
    const workspace = await development.createWorkspace(OWNER, {
      name: 'Project',
      projectType: 'web_application',
    });
    workspaceId = workspace.id;
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('scaffolds a supported template and records a real inspection', async () => {
    const result = await projects.scaffold(OWNER, workspaceId, 'react-vite-ts');
    expect(result.files).toContain('package.json');
    expect(result.inspection.selected?.id).toBe('react-vite');
    const dashboard = await projects.dashboard(OWNER, workspaceId);
    expect((dashboard.profile as { templateId: string }).templateId).toBe('react-vite-ts');
  });

  it('refuses to scaffold over a non-empty workspace', async () => {
    await projects.scaffold(OWNER, workspaceId, 'react-vite-ts');
    await expect(projects.scaffold(OWNER, workspaceId, 'vue-vite-ts')).rejects.toThrow(
      /empty workspace/i,
    );
  });

  it('creates a blocked dependency plan when the installer network is disabled', async () => {
    await projects.scaffold(OWNER, workspaceId, 'react-vite-ts');
    const plan = await projects.planDependencies(OWNER, workspaceId);
    expect(plan.status).toBe('blocked');
    expect(plan.plan.approvalRequired).toBe(true);
    expect(plan.plan.lifecycleScripts).toEqual([]);
  });

  it('creates an isolated SQLite database and an honest PostgreSQL contract', async () => {
    const sqlite = await projects.createDatabase(OWNER, workspaceId, 'sqlite');
    expect(sqlite.state).toBe('ready');
    expect(sqlite.relativePath).toBe('.ae-data/app.db');
    const postgres = await projects.createDatabase(OWNER, workspaceId, 'postgres');
    expect(postgres.state).toBe('blocked');
    expect((await projects.listDatabases(OWNER, workspaceId)).length).toBe(2);
  });

  it('parses ANSI-coloured Vitest output without inventing counts', () => {
    const output =
      '\u001b[2m Tests \u001b[22m \u001b[1m\u001b[32m3 passed\u001b[39m\u001b[22m\u001b[90m (3)\u001b[39m';
    expect(countProjectTestOutput(output)).toEqual({ passed: 3, failed: 0, skipped: 0 });
  });

  it('parses Node test runner output', () => {
    const output = 'ℹ tests 1\nℹ pass 1\nℹ fail 0\nℹ skipped 0\n';
    expect(countProjectTestOutput(output)).toEqual({ passed: 1, failed: 0, skipped: 0 });
  });

  it('records real test output counts without inventing a pass', async () => {
    await projects.scaffold(OWNER, workspaceId, 'react-vite-ts');
    const result = await projects.runTests(OWNER, workspaceId);
    expect(result.testRun.passedCount).toBe(2);
    expect(result.testRun.failedCount).toBe(0);
    expect(result.testRun.status).toBe('passed');
  });

  it('creates and inspects a service through an injected runtime', async () => {
    await projects.scaffold(OWNER, workspaceId, 'express-ts');
    const runtime = {
      async status() {
        return { state: 'ready' as const, detail: 'ready', image: 'node:test' };
      },
      async start() {
        return { running: true, detail: 'started', logs: '' };
      },
      async inspect() {
        return { running: true, detail: 'container=running' };
      },
      async stop() {},
      async logs() {
        return '';
      },
      async health() {
        return { state: 'healthy' as const, httpStatus: 200, latencyMs: 3, detail: 'healthy' };
      },
    } as unknown as DockerServiceRuntime;
    const manager = createServiceManager({
      development,
      repository: createSqliteProjectRepository({ db }),
      runtime,
      environment: environment(root),
    });
    const service = await manager.create(OWNER, {
      workspaceId,
      name: 'api',
      serviceType: 'backend',
      frameworkId: 'express-ts',
      projectPath: '.',
    });
    expect(service.state).toBe('created');
    const started = await manager.start(OWNER, service.id);
    expect(started.state).toBe('healthy');
    const inspected = await manager.inspect(OWNER, service.id);
    expect(inspected.running).toBe(true);
    const stopped = await manager.stop(OWNER, service.id);
    expect(stopped.state).toBe('stopped');
  });
});
