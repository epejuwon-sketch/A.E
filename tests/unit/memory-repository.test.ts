// @vitest-environment node
import type { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { openDatabase, runMigrations } from '@/lib/db';
import { createSqliteMemoryRepository, type MemoryRepository } from '@/lib/modules/memory';

const OWNER = 'owner-a';
const OTHER = 'owner-b';

let db: DatabaseSync;
let repository: MemoryRepository;
let tick: number;
let ids: number;

beforeEach(() => {
  db = openDatabase(':memory:');
  runMigrations(db);
  tick = 0;
  ids = 0;
  repository = createSqliteMemoryRepository({
    db,
    now: () => new Date(Date.UTC(2026, 0, 1, 12, 0, tick++)).toISOString(),
    generateId: () => `memory-${++ids}`,
  });
});

afterEach(() => {
  db.close();
});

describe('personal memory repository', () => {
  it('stores approved memories with provenance and retrieves relevant records', async () => {
    const created = await repository.create(OWNER, {
      category: 'preference',
      content: 'Prefers flat white coffee without sugar',
      provenance: 'Owner said so in conversation',
      confidence: 0.9,
      sourceType: 'conversation',
      sourceConversationId: 'conversation-1',
    });
    expect(created.deduplicated).toBe(false);
    expect(created.memory).toMatchObject({
      category: 'preference',
      sourceType: 'conversation',
      sourceConversationId: 'conversation-1',
      approvalState: 'approved',
    });

    const result = await repository.retrieve(OWNER, 'What coffee should I order?', { limit: 5 });
    expect(result.records.map((record) => record.id)).toContain(created.memory.id);
    expect(result.totalMatched).toBeGreaterThan(0);
  });

  it('keeps pending candidates out of retrieval until approved', async () => {
    const pending = await repository.create(OWNER, {
      category: 'preference',
      content: 'May prefer window seats on flights',
      provenance: 'Suggested by heuristic',
      verificationState: 'inferred',
      approvalState: 'pending',
    });

    expect((await repository.retrieve(OWNER, 'window seats')).records).toHaveLength(0);
    const updated = await repository.update(OWNER, pending.memory.id, {
      approvalState: 'approved',
      reason: 'Owner confirmed',
    });
    expect(updated?.approvalState).toBe('approved');
    expect((await repository.retrieve(OWNER, 'window seats')).records).toHaveLength(1);
  });

  it('records corrections as revisions and marks the memory corrected', async () => {
    const created = await repository.create(OWNER, {
      category: 'project',
      content: 'The launch date is March',
      provenance: 'Owner note',
    });
    const updated = await repository.update(OWNER, created.memory.id, {
      content: 'The launch date is April',
      reason: 'Owner corrected the month',
    });
    expect(updated).toMatchObject({
      content: 'The launch date is April',
      verificationState: 'corrected',
    });
    const revisions = await repository.revisions(OWNER, created.memory.id);
    expect(revisions.map((revision) => revision.reason)).toEqual([
      'created',
      'Owner corrected the month',
    ]);
    const audit = await repository.audit(OWNER);
    expect(audit.map((entry) => entry.action)).toContain('memory.updated');
  });

  it('supersedes an outdated record while preserving history', async () => {
    const created = await repository.create(OWNER, {
      category: 'decision',
      content: 'We chose the blue design',
      provenance: 'Owner decision',
      attributes: { key: 'design', value: 'blue' },
    });
    const superseded = await repository.supersede(OWNER, created.memory.id, {
      category: 'decision',
      content: 'We chose the silver design',
      reason: 'Owner changed the decision',
      attributes: { key: 'design', value: 'silver' },
      provenance: 'Owner correction',
    });
    expect(superseded?.previous.supersededBy).toBe(superseded?.replacement.id);
    const result = await repository.retrieve(OWNER, 'design decision');
    expect(result.records.map((record) => record.content)).toEqual(['We chose the silver design']);
    const audit = await repository.audit(OWNER);
    expect(audit.map((entry) => entry.action)).toContain('memory.superseded');
  });

  it('detects competing attribute values as conflicts', async () => {
    const first = await repository.create(OWNER, {
      category: 'decision',
      content: 'Deployment target is Vercel',
      attributes: { key: 'deployment', value: 'vercel' },
      provenance: 'Owner note',
    });
    const second = await repository.create(OWNER, {
      category: 'decision',
      content: 'Deployment target is Fly.io',
      attributes: { key: 'deployment', value: 'fly' },
      provenance: 'Owner note',
    });
    const conflicts = await repository.findConflicts(OWNER, first.memory.id);
    expect(conflicts.some((conflict) => conflict.right.id === second.memory.id)).toBe(true);
    const result = await repository.retrieve(OWNER, 'deployment target');
    expect(result.conflicts.length).toBeGreaterThan(0);
  });

  it('soft deletes, excludes deleted memories and keeps an audit trail', async () => {
    const created = await repository.create(OWNER, {
      category: 'reference',
      content: 'Temporary reference note',
      provenance: 'Owner note',
    });
    expect(await repository.remove(OWNER, created.memory.id)).toBe(true);
    expect((await repository.get(OWNER, created.memory.id))?.deletedAt).not.toBeNull();
    expect((await repository.retrieve(OWNER, 'temporary reference')).records).toHaveLength(0);
    expect((await repository.list(OWNER)).items).toHaveLength(0);
    expect((await repository.audit(OWNER)).map((entry) => entry.action)).toContain(
      'memory.deleted',
    );
  });

  it('deduplicates repeated content and isolates owners', async () => {
    const first = await repository.create(OWNER, {
      category: 'reference',
      content: 'The spare key is with Ada',
      provenance: 'Owner note',
    });
    const duplicate = await repository.create(OWNER, {
      category: 'reference',
      content: 'The spare key is with Ada',
      provenance: 'Owner note',
    });
    expect(duplicate.deduplicated).toBe(true);
    expect(duplicate.memory.id).toBe(first.memory.id);
    expect((await repository.list(OTHER)).items).toHaveLength(0);
    expect(await repository.get(OTHER, first.memory.id)).toBeNull();
  });

  it('excludes expired memories from retrieval', async () => {
    const expired = await repository.create(OWNER, {
      category: 'reference',
      content: 'Ephemeral hotel wifi password',
      provenance: 'Owner note',
      expiresAt: '2025-01-01T00:00:00.000Z',
    });
    expect((await repository.retrieve(OWNER, 'hotel wifi')).records).toHaveLength(0);
    expect(expired.memory.expiresAt).toBe('2025-01-01T00:00:00.000Z');
  });

  it('reports storage health', async () => {
    await expect(repository.describe()).resolves.toMatchObject({
      state: 'ready',
      driver: 'sqlite',
      recordCount: 0,
    });
  });
});
