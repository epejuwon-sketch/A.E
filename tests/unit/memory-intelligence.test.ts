// @vitest-environment node
import type { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { openDatabase, runMigrations } from '@/lib/db';
import {
  applyMemoryCommand,
  createMemoryService,
  createSqliteMemoryRepository,
  detectMemoryCommand,
  type MemoryRepository,
} from '@/lib/modules/memory';
import type { WaterflowBus } from '@/lib/modules/waterflow';

const OWNER = 'owner';
const OTHER = 'other-owner';

let db: DatabaseSync;
let repository: MemoryRepository;
let service: ReturnType<typeof createMemoryService>;
let current: string;
let ids: number;
let bus: WaterflowBus;

beforeEach(() => {
  db = openDatabase(':memory:');
  runMigrations(db);
  current = '2026-01-01T12:00:00.000Z';
  ids = 0;
  repository = createSqliteMemoryRepository({
    db,
    now: () => current,
    generateId: () => `memory-${++ids}`,
  });
  bus = {
    publish: () => Promise.resolve(true),
    subscribe: () => () => undefined,
    listenerCount: () => 0,
  };
  service = createMemoryService({ repository, bus });
});

afterEach(() => {
  db.close();
});

describe('typed memory and retention intelligence', () => {
  it('stores a title, category detail, importance and source reliability', async () => {
    const created = await repository.create(OWNER, {
      category: 'decision',
      categoryDetail: 'technical_architecture',
      title: 'Database choice',
      content: 'Use SQLite for durable owner-scoped state',
      importance: 0.9,
      sourceReliability: 0.85,
      provenance: 'Owner decision',
    });
    expect(created.memory).toMatchObject({
      title: 'Database choice',
      categoryDetail: 'technical_architecture',
      importance: 0.9,
      sourceReliability: 0.85,
      revisionNumber: 1,
      archivedAt: null,
      lastRetrievedAt: null,
    });
  });

  it('marks selected records as retrieved and excludes archived records', async () => {
    const created = await repository.create(OWNER, {
      category: 'reference',
      content: 'The release checklist includes a rollback plan',
      provenance: 'Owner note',
    });
    const first = await repository.retrieve(OWNER, 'rollback plan');
    expect(first.records[0]?.lastRetrievedAt).toBe(current);
    expect((await repository.get(OWNER, created.memory.id))?.lastRetrievedAt).toBe(current);

    await service.archive(OWNER, created.memory.id, true);
    expect((await repository.retrieve(OWNER, 'rollback plan')).records).toHaveLength(0);
    expect((await repository.list(OWNER)).items).toHaveLength(0);
    expect((await repository.list(OWNER, { includeArchived: true })).items[0]?.archivedAt).toBe(
      current,
    );
    await service.archive(OWNER, created.memory.id, false);
    expect((await repository.retrieve(OWNER, 'rollback plan')).records).toHaveLength(1);
  });

  it('archives expired temporary memory without touching durable records', async () => {
    await repository.create(OWNER, {
      category: 'reference',
      content: 'Temporary access code for the hotel',
      retention: 'until',
      expiresAt: '2025-12-31T00:00:00.000Z',
      provenance: 'Owner note',
    });
    await repository.create(OWNER, {
      category: 'decision',
      content: 'The project database decision is permanent',
      retention: 'durable',
      provenance: 'Owner decision',
    });
    expect(await service.expireDue(OWNER)).toBe(1);
    expect((await repository.retrieve(OWNER, 'hotel access code')).records).toHaveLength(0);
    expect((await repository.retrieve(OWNER, 'project database')).records).toHaveLength(1);
    expect((await repository.audit(OWNER)).map((entry) => entry.action)).toContain(
      'memory.expired',
    );
  });

  it('records project status as a superseding history rather than overwriting it', async () => {
    const first = await service.recordProjectStatus(OWNER, {
      project: 'A E',
      status: 'Foundation complete',
      verified: true,
      commit: 'abc123',
      source: 'Owner verified repository state',
    });
    expect(first.superseded).toBe(false);
    expect(first.memory.verificationState).toBe('explicit');

    const second = await service.recordProjectStatus(OWNER, {
      project: 'A E',
      status: 'Memory layer in progress',
      verified: false,
      source: 'Owner report, not independently verified',
    });
    expect(second.superseded).toBe(true);
    expect(second.memory.content).toContain('last reported, unverified');
    expect(second.memory.verificationState).toBe('unverified');

    const active = await repository.retrieve(OWNER, 'A E project status');
    expect(active.records).toHaveLength(1);
    expect(active.records[0]?.content).toContain('Memory layer in progress');
    const revisions = await repository.revisions(OWNER, first.memory.id);
    expect(revisions.some((revision) => revision.reason.includes('superseded by'))).toBe(true);
  });

  it('rejects sensitive content in memory commands and proposals', async () => {
    expect(detectMemoryCommand('Remember that my password is hunter2')).toBeNull();
    const result = await applyMemoryCommand(
      OWNER,
      'Remember that my API key is sk-secret',
      repository,
    );
    expect(result.created).toBe(0);
    expect((await repository.list(OWNER)).items).toHaveLength(0);
  });

  it('keeps pending proposals out of retrieval until explicitly approved', async () => {
    const proposal = await service.create(OWNER, {
      category: 'preference',
      categoryDetail: 'communication_preference',
      content: 'Prefers compact status updates',
      provenance: 'Suggested from conversation',
      verificationState: 'inferred',
      approvalState: 'pending',
    });
    expect((await repository.retrieve(OWNER, 'compact status updates')).records).toHaveLength(0);
    await service.update(OWNER, proposal.memory.id, {
      approvalState: 'approved',
      reason: 'Owner approved proposal',
    });
    expect((await repository.retrieve(OWNER, 'compact status updates')).records).toHaveLength(1);
  });

  it('isolates every new memory field by owner', async () => {
    const created = await repository.create(OWNER, {
      category: 'project',
      categoryDetail: 'active_project',
      title: 'Owner project',
      content: 'Owner-only project context',
      provenance: 'Owner note',
    });
    expect(await repository.get(OTHER, created.memory.id)).toBeNull();
    expect((await repository.list(OTHER, { includeArchived: true })).items).toHaveLength(0);
    expect((await repository.retrieve(OTHER, 'owner project')).records).toHaveLength(0);
  });
});
