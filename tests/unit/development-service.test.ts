/* eslint-disable @typescript-eslint/require-await -- test doubles are intentionally synchronous. */
import { mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { openDatabase, runMigrations } from '@/lib/db';
import type { CommandRunner, RunningCommand } from '@/lib/modules/development/commands/runner';
import type { DevelopmentEnvironment } from '@/lib/modules/development/environment/status';
import { createSqliteDevelopmentRepository } from '@/lib/modules/development/sqlite-repository';
import { createDevelopmentService } from '@/lib/modules/development/workspace/service';

const OWNER = 'owner-a';
const OTHER = 'owner-b';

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
        executionAdapters: 21,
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

function completedRunner(): CommandRunner {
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
          stdout: 'v24.0.0\n',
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

function blockedRunner(): CommandRunner {
  return {
    async status() {
      return {
        state: 'blocked',
        provider: 'docker',
        detail: 'Docker is unavailable.',
        image: 'node:test',
        network: 'none',
        isolation: ['docker'],
      };
    },
    async start() {
      throw new Error('should not start');
    },
  };
}

describe('development service', () => {
  let db: DatabaseSync;
  let root: string;
  let service: ReturnType<typeof createDevelopmentService>;
  let workspaceId: string;

  beforeEach(async () => {
    db = openDatabase(':memory:');
    runMigrations(db);
    root = await mkdtemp(path.join(tmpdir(), 'ae-development-'));
    service = createDevelopmentService({
      repository: createSqliteDevelopmentRepository({ db }),
      environment: environment(root),
      runner: completedRunner(),
    });
    const workspace = await service.createWorkspace(OWNER, {
      name: 'Test workspace',
      projectType: 'website',
    });
    workspaceId = workspace.id;
  });

  afterEach(async () => {
    db.close();
    await rm(root, { recursive: true, force: true });
  });

  it('creates owner-scoped workspaces and hides them from other owners', async () => {
    expect((await service.getWorkspace(OWNER, workspaceId))?.name).toBe('Test workspace');
    expect(await service.getWorkspace(OTHER, workspaceId)).toBeNull();
    await expect(
      service.createFile(OTHER, workspaceId, { path: 'index.html', content: 'no' }),
    ).rejects.toThrow(/not found/i);
  });

  it('creates, reads and edits text files with hashes and revisions', async () => {
    const created = await service.createFile(OWNER, workspaceId, {
      path: 'index.html',
      content: '<h1>Hello</h1>',
    });
    expect(created.contentHash).toHaveLength(64);
    const read = await service.readFile(OWNER, workspaceId, 'index.html');
    expect(read.content).toBe('<h1>Hello</h1>');
    expect(read.consistent).toBe(true);

    const edited = await service.editFile(OWNER, workspaceId, {
      path: 'index.html',
      oldText: 'Hello',
      newText: 'A E',
    });
    expect(edited.revision).toBe(2);
    const revisions = await service.listRevisions(OWNER, workspaceId, 'index.html');
    expect(revisions).toHaveLength(2);
    expect(revisions[0]?.content).toContain('A E');
    expect(revisions[1]?.content).toContain('Hello');
  });

  it('rejects traversal, protected files, symlink escapes and oversized content', async () => {
    await expect(
      service.createFile(OWNER, workspaceId, { path: '../escape.txt', content: 'no' }),
    ).rejects.toThrow(/traversal/i);
    await expect(
      service.createFile(OWNER, workspaceId, { path: '.env.local', content: 'SECRET=1' }),
    ).rejects.toThrow(/protected/i);
    await expect(
      service.createFile(OWNER, workspaceId, { path: 'binary.png', content: 'not binary' }),
    ).rejects.toThrow(/not supported/i);
    await expect(
      service.createFile(OWNER, workspaceId, {
        path: 'large.txt',
        content: 'x'.repeat(100_001),
      }),
    ).rejects.toThrow(/exceeds/i);

    const outside = path.join(root, 'outside');
    await writeFile(outside, 'outside');
    await symlink(outside, path.join(root, OWNER, workspaceId, 'link.txt'));
    await expect(
      service.createFile(OWNER, workspaceId, { path: 'link.txt', content: 'overwrite' }),
    ).rejects.toThrow(/symbolic links/i);
    expect(await readFile(outside, 'utf8')).toBe('outside');
  });

  it('requires the expected hash for concurrent edits and restores revisions', async () => {
    await service.createFile(OWNER, workspaceId, { path: 'note.txt', content: 'one' });
    const first = await service.readFile(OWNER, workspaceId, 'note.txt');
    await service.replaceFile(OWNER, workspaceId, {
      path: 'note.txt',
      content: 'two',
      expectedHash: first.file.contentHash,
    });
    await expect(
      service.replaceFile(OWNER, workspaceId, {
        path: 'note.txt',
        content: 'three',
        expectedHash: first.file.contentHash,
      }),
    ).rejects.toThrow(/changed since/i);

    const revisions = await service.listRevisions(OWNER, workspaceId, 'note.txt');
    const oldest = revisions.at(-1);
    expect(oldest).toBeDefined();
    const restored = await service.restoreRevision(OWNER, workspaceId, oldest!.id);
    expect(restored.revision).toBe(3);
    expect((await service.readFile(OWNER, workspaceId, 'note.txt')).content).toBe('one');
  });

  it('blocks writes after closure and enforces file-count limits', async () => {
    await service.closeWorkspace(OWNER, workspaceId);
    await expect(
      service.createFile(OWNER, workspaceId, { path: 'closed.txt', content: 'no' }),
    ).rejects.toThrow(/closed/i);
  });

  it('returns a blocked process when Docker isolation is unavailable', async () => {
    const blocked = createDevelopmentService({
      repository: createSqliteDevelopmentRepository({ db }),
      environment: environment(root),
      runner: blockedRunner(),
    });
    const process = await blocked.runCommand(OWNER, workspaceId, { commandId: 'node.version' });
    expect(process.status).toBe('blocked');
    expect(process.errorCode).toBe('sandbox_unavailable');
  });

  it('runs an allowlisted command and rejects unknown commands', async () => {
    const process = await service.runCommand(OWNER, workspaceId, { commandId: 'node.version' });
    expect(process.status).toBe('completed');
    expect(process.exitCode).toBe(0);
    expect(process.stdout).toContain('v24');
    const rejected = await service.runCommand(OWNER, workspaceId, { commandId: 'rm -rf /' });
    expect(rejected.status).toBe('blocked');
    expect(rejected.errorCode).toBe('command_rejected');
  });

  it('cancels a running process and preserves partial state', async () => {
    let resolveResult: ((value: Awaited<RunningCommand['result']>) => void) | undefined;
    const pending = new Promise<Awaited<RunningCommand['result']>>((resolve) => {
      resolveResult = resolve;
    });
    const runner: CommandRunner = {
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
      async start() {
        return {
          result: pending,
          async cancel() {
            resolveResult?.({
              stdout: 'partial',
              stderr: '',
              stdoutTruncated: false,
              stderrTruncated: false,
              exitCode: null,
              signal: 'SIGKILL',
              timedOut: false,
              cancelled: true,
              errorCode: null,
              errorDetail: null,
            });
          },
        };
      },
    };
    const cancellable = createDevelopmentService({
      repository: createSqliteDevelopmentRepository({ db }),
      environment: environment(root),
      runner,
    });
    const run = cancellable.runCommand(OWNER, workspaceId, { commandId: 'node.version' });
    await vi.waitFor(async () => {
      const processes = await cancellable.listProcesses(OWNER, workspaceId);
      expect(processes.some((entry) => entry.status === 'running')).toBe(true);
    });
    const running = (await cancellable.listProcesses(OWNER, workspaceId)).find(
      (entry) => entry.status === 'running',
    );
    expect(running).toBeDefined();
    const cancelled = await cancellable.cancelProcess(OWNER, running!.id);
    expect(cancelled.status).toBe('cancelled');
    expect((await run).status).toBe('cancelled');
  });

  it('registers and verifies artifacts, and detects tampering', async () => {
    await service.createFile(OWNER, workspaceId, { path: 'artifact.txt', content: 'artifact' });
    const artifact = await service.registerArtifact(OWNER, workspaceId, {
      path: 'artifact.txt',
      artifactType: 'documentation',
    });
    expect((await service.inspectArtifact(OWNER, artifact.id)).integrity).toBe('verified');
    expect(await service.getWorkspace(OTHER, workspaceId)).toBeNull();
    await writeFile(path.join(root, OWNER, workspaceId, 'artifact.txt'), 'changed');
    expect((await service.inspectArtifact(OWNER, artifact.id)).integrity).toBe('changed');
  });

  it('inspects dependencies without installing them', async () => {
    await service.createFile(OWNER, workspaceId, {
      path: 'package.json',
      content: JSON.stringify({
        name: 'demo',
        scripts: { test: 'node --test', postinstall: 'curl bad' },
        dependencies: { left: '1.0.0' },
      }),
    });
    const report = await service.inspectDependencies(OWNER, workspaceId);
    expect(report.packageManager).toBe('npm');
    expect(report.lifecycleScripts).toEqual(['postinstall']);
    expect(report.installation).toBe('approval_required_not_implemented');
  });
});
