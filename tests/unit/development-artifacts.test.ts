/* eslint-disable @typescript-eslint/require-await -- test doubles are intentionally synchronous. */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { openDatabase, runMigrations } from '@/lib/db';
import type { DevelopmentEnvironment } from '@/lib/modules/development/environment/status';
import { createSqliteDevelopmentRepository } from '@/lib/modules/development/sqlite-repository';
import { createDevelopmentService } from '@/lib/modules/development/workspace/service';

function environment(root: string): DevelopmentEnvironment {
  return {
    status: async () => ({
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
        state: 'blocked',
        provider: 'docker',
        detail: 'blocked',
        image: 'node:test',
        network: 'none',
        isolation: ['docker'],
      },
      preview: { state: 'unavailable', provider: 'none', detail: 'none', url: null },
      limits: { storageLimitBytes: 1_000_000, fileLimit: 50, fileSizeLimitBytes: 100_000 },
      executionAdapters: 12,
    }),
    limits: () => ({ storageLimitBytes: 1_000_000, fileLimit: 50, fileSizeLimitBytes: 100_000 }),
    workspaceRoot: (ownerId, workspaceId) => path.join(root, ownerId, workspaceId),
  };
}

describe('development artifacts', () => {
  let db: DatabaseSync;
  let root: string;
  let service: ReturnType<typeof createDevelopmentService>;
  let workspaceId: string;

  beforeEach(async () => {
    db = openDatabase(':memory:');
    runMigrations(db);
    root = await mkdtemp(path.join(tmpdir(), 'ae-artifacts-'));
    service = createDevelopmentService({
      repository: createSqliteDevelopmentRepository({ db }),
      environment: environment(root),
      runner: {
        status: async () => ({
          state: 'blocked',
          provider: 'docker',
          detail: 'blocked',
          image: 'node:test',
          network: 'none',
          isolation: ['docker'],
        }),
        start: async () => {
          throw new Error('not used');
        },
      },
    });
    workspaceId = (
      await service.createWorkspace('artifact-owner', {
        name: 'Artifacts',
        projectType: 'documentation',
      })
    ).id;
  });

  afterEach(async () => {
    db.close();
    await rm(root, { recursive: true, force: true });
  });

  it('registers an artifact, verifies its hash and detects tampering', async () => {
    await service.createFile('artifact-owner', workspaceId, {
      path: 'report.md',
      content: '# Report',
    });
    const artifact = await service.registerArtifact('artifact-owner', workspaceId, {
      path: 'report.md',
      artifactType: 'documentation',
    });
    expect(artifact.verificationStatus).toBe('unverified');
    expect((await service.inspectArtifact('artifact-owner', artifact.id)).integrity).toBe(
      'verified',
    );
    await writeFile(path.join(root, 'artifact-owner', workspaceId, 'report.md'), '# Tampered');
    expect((await service.inspectArtifact('artifact-owner', artifact.id)).integrity).toBe(
      'changed',
    );
  });

  it('does not expose artifacts across owners', async () => {
    await service.createFile('artifact-owner', workspaceId, {
      path: 'report.md',
      content: '# Report',
    });
    const artifact = await service.registerArtifact('artifact-owner', workspaceId, {
      path: 'report.md',
      artifactType: 'documentation',
    });
    await expect(service.inspectArtifact('other-owner', artifact.id)).rejects.toThrow(/not found/i);
  });
});
