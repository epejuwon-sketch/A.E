// @vitest-environment node
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { openDatabase, runMigrations } from '@/lib/db';
import { createAttachmentRepository } from '@/lib/modules/attachments';
import { createSqliteConversationRepository } from '@/lib/modules/conversation';
import { createGameRepository, createGameService, type GameService } from '@/lib/modules/game';
import type { IntelligenceProvider } from '@/lib/modules/intelligence';
import type { WaterflowBus } from '@/lib/modules/waterflow/bus';
import { ConflictError, NotFoundError } from '@/lib/platform/errors';

const OWNER = 'owner';
const OTHER = 'someone-else';

let db: DatabaseSync;
let root: string;
let service: GameService;
let topics: string[];

function makeService(): GameService {
  const now = () => '2026-04-01T12:00:00.000Z';
  const provider = {
    status: () =>
      Promise.resolve({
        id: 'gemini',
        displayName: 'Gemini',
        state: 'unconfigured',
        verified: false,
        usable: false,
        detail: 'No key.',
        model: 'gemini-test',
      }),
  } as unknown as IntelligenceProvider;
  const bus = {
    publish: (envelope: { topic: string }) => {
      topics.push(envelope.topic);
      return Promise.resolve();
    },
  } as unknown as WaterflowBus;
  return createGameService({
    repository: createGameRepository({ db, generateId: () => randomUUID() }),
    conversations: createSqliteConversationRepository({
      db,
      now,
      generateId: () => randomUUID(),
    }),
    attachments: createAttachmentRepository({
      db,
      root,
      now,
      generateId: () => randomUUID(),
    }),
    provider,
    bus,
    now,
  });
}

beforeEach(async () => {
  db = openDatabase(':memory:');
  runMigrations(db);
  root = await mkdtemp(path.join(tmpdir(), 'ae-game-'));
  topics = [];
  service = makeService();
});

afterEach(async () => {
  db.close();
  await rm(root, { recursive: true, force: true });
});

describe('game service', () => {
  it('creates an owner-scoped playable project from a template', async () => {
    const project = await service.createProject(OWNER, {
      name: 'Silver Ascent',
      templateId: 'platformer',
      description: 'A quiet climb.',
    });

    expect(project.name).toBe('Silver Ascent');
    expect(project.dimension).toBe('2d');
    expect(project.currentVersion).toBe(1);
    expect(project.project.levels.length).toBeGreaterThan(0);
    expect(project.metrics.entityCount).toBeGreaterThan(0);
    expect(project.assets).toEqual([]);
    expect(project.builds).toEqual([]);
    expect(topics).toContain('game.project.created');

    expect(
      service.listProjects(OTHER, { status: 'all', sort: 'updated', limit: 20, offset: 0 }),
    ).toMatchObject({
      items: [],
      total: 0,
    });
    expect(await service.projectDetail(OTHER, project.id)).toBeNull();
  });

  it('saves immutable versions, rejects stale writes and restores snapshots', async () => {
    const created = await service.createProject(OWNER, {
      name: 'Versioned Game',
      templateId: 'puzzle',
    });
    const draft = structuredClone(created.project);
    draft.title = 'Versioned Game II';
    const saved = await service.saveVersion(OWNER, created.id, {
      action: 'save',
      project: draft,
      expectedVersion: 1,
    });
    expect(saved.currentVersion).toBe(2);
    expect(saved.name).toBe('Versioned Game II');
    expect(saved.versions).toHaveLength(2);

    await expect(
      service.saveVersion(OWNER, created.id, {
        action: 'save',
        project: draft,
        expectedVersion: 1,
      }),
    ).rejects.toBeInstanceOf(ConflictError);

    const restored = await service.saveVersion(OWNER, created.id, {
      action: 'restore',
      version: 1,
    });
    expect(restored.currentVersion).toBe(3);
    expect(restored.project.title).toBe('Versioned Game');
    expect(restored.versions).toHaveLength(3);
  });

  it('duplicates a project without exposing it to another owner', async () => {
    const created = await service.createProject(OWNER, {
      name: 'Original',
      templateId: 'racing',
    });
    const copy = await service.duplicateProject(OWNER, created.id);
    expect(copy.id).not.toBe(created.id);
    expect(copy.name).toContain('Original');
    expect(copy.currentVersion).toBe(1);
    expect(await service.projectDetail(OTHER, copy.id)).toBeNull();
    await expect(service.duplicateProject(OTHER, created.id)).rejects.toBeInstanceOf(NotFoundError);
  });

  it('renders a sandboxed preview with the saved game data', async () => {
    const created = await service.createProject(OWNER, {
      name: 'Preview Game',
      templateId: 'platformer',
    });
    const html = await service.previewHtml(OWNER, created.id);
    expect(html).toContain('Preview Game');
    expect(html).toContain("default-src 'none'");
    expect(html).toContain('ae-game-root');
    expect(html).toContain('script-src');
    expect(html).toContain('connect-src data: blob:');
  });

  it('builds and downloads a self-contained HTML game', async () => {
    const created = await service.createProject(OWNER, {
      name: 'Build Game',
      templateId: 'platformer',
    });
    const repository = createGameRepository({ db, generateId: () => randomUUID() });
    const build = repository.createBuild({
      ownerId: OWNER,
      projectId: created.id,
      projectVersion: 1,
      runtimeVersion: '1.0.0',
      jobId: null,
      warnings: [],
      metadata: {},
    });
    const completed = await service.runBuild(OWNER, created.id, build.id);
    expect(completed.status).toBe('completed');
    expect(completed.sizeBytes).toBeGreaterThan(1_000);
    expect(completed.sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(topics).toContain('game.build.completed');

    const download = service.buildDownload(OWNER, created.id, build.id);
    expect(download?.html).toContain('Build Game');
    expect(download?.html).toContain('A E Game runtime');
    expect(service.buildDownload(OTHER, created.id, build.id)).toBeNull();
  });

  it('creates every supported template as a valid playable project', async () => {
    for (const template of [
      'platformer',
      'puzzle',
      'exploration',
      'racing',
      'adventure',
      'obstacle',
      'educational',
      'blank',
    ]) {
      const project = await service.createProject(OWNER, {
        name: `Template ${template}`,
        templateId: template,
      });
      expect(project.project.levels.length, template).toBeGreaterThan(0);
      if (template !== 'educational') {
        expect(project.metrics.entityCount, template).toBeGreaterThan(0);
      }
    }
  });

  it('reports honest storage, runtime and provider status', async () => {
    await service.createProject(OWNER, { name: 'Status Game', templateId: 'platformer' });
    const status = await service.status(OWNER);
    expect(status.storage.ready).toBe(true);
    expect(status.runtime.bundleReady).toBe(true);
    expect(status.provider.usable).toBe(false);
    expect(status.provider.state).toBe('unconfigured');
    expect(status.projects).toBe(1);
  });
});
