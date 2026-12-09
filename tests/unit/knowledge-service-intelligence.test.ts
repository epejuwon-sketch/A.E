/* eslint-disable @typescript-eslint/require-await -- test doubles are deliberately synchronous. */
// @vitest-environment node
import type { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { openDatabase, runMigrations } from '@/lib/db';
import { createSqliteConversationRepository } from '@/lib/modules/conversation';
import { createSqliteDocumentRepository } from '@/lib/modules/documents';
import {
  createGeminiEmbeddingProvider,
  createKnowledgeIntelligenceService,
  createSqliteKnowledgeIntelligenceRepository,
  type KnowledgeIntelligenceRepository,
} from '@/lib/modules/knowledge';
import { createSqliteMemoryRepository } from '@/lib/modules/memory';
import type { ResearchRepository } from '@/lib/modules/research';
import type { WaterflowBus } from '@/lib/modules/waterflow';

const OWNER = 'owner';

const researchStub = {
  listRecentReports: async () => [],
  listRecentEvidence: async () => [],
  listProjects: async () => ({ items: [], total: 0 }),
} as unknown as ResearchRepository;

describe('knowledge intelligence service', () => {
  let db: DatabaseSync;
  let repository: KnowledgeIntelligenceRepository;
  let memory: ReturnType<typeof createSqliteMemoryRepository>;
  let documents: ReturnType<typeof createSqliteDocumentRepository>;
  let conversations: ReturnType<typeof createSqliteConversationRepository>;
  let bus: WaterflowBus;

  beforeEach(async () => {
    db = openDatabase(':memory:');
    runMigrations(db);
    repository = createSqliteKnowledgeIntelligenceRepository({
      db,
      now: () => '2026-12-09T12:00:00.000Z',
      generateId: (() => {
        let counter = 0;
        return () => `id-${++counter}`;
      })(),
    });
    memory = createSqliteMemoryRepository({
      db,
      now: () => '2026-12-09T12:00:00.000Z',
      generateId: (() => {
        let counter = 0;
        return () => `memory-${++counter}`;
      })(),
    });
    documents = createSqliteDocumentRepository({
      db,
      now: () => '2026-12-09T12:00:00.000Z',
      generateId: (() => {
        let counter = 0;
        return () => `document-${++counter}`;
      })(),
    });
    conversations = createSqliteConversationRepository({
      db,
      now: () => '2026-12-09T12:00:00.000Z',
      generateId: (() => {
        let counter = 0;
        return () => `conversation-${++counter}`;
      })(),
    });
    bus = { publish: async () => true, subscribe: () => () => undefined, listenerCount: () => 0 };
    await memory.create(OWNER, {
      category: 'project',
      content: 'The A E mobile baseline is iPhone XR at 414 by 896 CSS pixels.',
      provenance: 'Owner brief',
      confidence: 1,
      importance: 0.9,
      sourceReliability: 1,
      verificationState: 'explicit',
      approvalState: 'approved',
      attributes: { project: 'A E', key: 'primary_device', value: 'iPhone XR' },
    });
    await documents.ingest({
      ownerId: OWNER,
      sourceType: 'upload',
      sourceId: 'upload-1',
      name: 'responsive-brief.md',
      mimeType: 'text/markdown',
      bytes: new TextEncoder().encode(
        '# Responsive baseline\n\nThe iPhone XR viewport is the primary mobile baseline. Tablets and desktop scale from it.',
      ),
    });
  });

  afterEach(() => db.close());

  it('retrieves across memory and documents with context and audit provenance', async () => {
    const service = createKnowledgeIntelligenceService({
      memory,
      documents,
      conversations,
      research: researchStub,
      repository,
      bus,
      now: () => new Date('2026-12-09T12:00:00.000Z'),
    });
    const result = await service.search(OWNER, 'iPhone XR responsive baseline', { limit: 10 });
    expect(result.hits.length).toBeGreaterThan(0);
    expect(result.context.items.length).toBeGreaterThan(0);
    expect(result.retrieval.selected.length).toBeGreaterThan(0);
    expect(result.context.auditId).toBeTruthy();
    expect(result.hits.some((hit) => hit.source === 'document')).toBe(true);
    expect(result.hits.some((hit) => hit.source === 'project' || hit.source === 'memory')).toBe(
      true,
    );
    expect(result.embeddings.operational).toBe(false);
    const audit = db
      .prepare('SELECT COUNT(*) AS count FROM knowledge_retrieval_audit WHERE owner_id = ?')
      .get(OWNER) as { count: number };
    expect(audit.count).toBe(1);
  });

  it('creates entities and relationships only from deterministic matches', async () => {
    const service = createKnowledgeIntelligenceService({
      memory,
      documents,
      conversations,
      research: researchStub,
      repository,
      bus,
    });
    await service.search(OWNER, 'A E iPhone XR baseline', { limit: 10 });
    const entities = await service.entities(OWNER);
    expect(entities.some((entity) => entity.canonicalName === 'A E')).toBe(true);
    expect(entities.some((entity) => entity.canonicalName === 'iPhone XR')).toBe(true);
    const relationships = await service.relationships(OWNER);
    expect(Array.isArray(relationships)).toBe(true);
  });

  it('indexes and uses semantic vectors only after verification', async () => {
    const provider = createGeminiEmbeddingProvider({
      apiKey: 'test-key',
      dimensions: 3,
      embed: async (texts) => texts.map(() => [1, 0, 0]),
    });
    const service = createKnowledgeIntelligenceService({
      memory,
      documents,
      conversations,
      research: researchStub,
      repository,
      embeddingProvider: provider,
      bus,
    });
    expect((await service.embeddingStatus(OWNER)).operational).toBe(false);
    await service.verifyEmbeddings(OWNER);
    const indexed = await service.indexEmbeddings(OWNER);
    expect(indexed.indexed).toBeGreaterThan(0);
    expect(indexed.status.ready).toBeGreaterThan(0);
    const result = await service.search(OWNER, 'iPhone XR', { limit: 10 });
    expect(result.embeddings.operational).toBe(true);
    expect(result.hits.some((hit) => typeof hit.semanticScore === 'number')).toBe(true);
  });
});
