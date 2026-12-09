// @vitest-environment node
import type { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { openDatabase, runMigrations } from '@/lib/db';
import {
  createSqliteConversationRepository,
  type ConversationRepository,
} from '@/lib/modules/conversation';
import { createSqliteDocumentRepository, type DocumentRepository } from '@/lib/modules/documents';
import type { DriveService, DriveStatus } from '@/lib/modules/google-drive';
import { createKnowledgeService, type KnowledgeService } from '@/lib/modules/knowledge';
import { createSqliteMemoryRepository, type MemoryRepository } from '@/lib/modules/memory';
import type { WaterflowBus } from '@/lib/modules/waterflow';

const OWNER = 'owner';
const OTHER = 'other-owner';

let db: DatabaseSync;
let memory: MemoryRepository;
let documents: DocumentRepository;
let conversations: ConversationRepository;
let knowledge: KnowledgeService;
let bus: WaterflowBus;
let ids: number;

function driveStatus(): DriveStatus {
  return {
    state: 'unconfigured',
    configured: false,
    connected: false,
    verified: false,
    detail: 'Google Drive OAuth is not configured.',
    accountLabel: null,
    scopes: [],
    connectedAt: null,
    lastVerifiedAt: null,
    missing: ['GOOGLE_OAUTH_CLIENT_ID'],
    indexedDocuments: 0,
  };
}

beforeEach(() => {
  db = openDatabase(':memory:');
  runMigrations(db);
  ids = 0;
  memory = createSqliteMemoryRepository({
    db,
    now: () => '2026-01-01T12:00:00.000Z',
    generateId: () => `memory-${++ids}`,
  });
  documents = createSqliteDocumentRepository({
    db,
    now: () => '2026-01-01T12:00:00.000Z',
    generateId: () => `document-${++ids}`,
  });
  conversations = createSqliteConversationRepository({
    db,
    now: () => '2026-01-01T12:00:00.000Z',
    generateId: () => `conversation-${++ids}`,
  });
  bus = {
    publish: () => Promise.resolve(true),
    subscribe: () => () => undefined,
    listenerCount: () => 0,
  };
  knowledge = createKnowledgeService({
    memory,
    documents,
    conversations,
    drive: { status: () => Promise.resolve(driveStatus()) } as unknown as DriveService,
    bus,
  });
});

afterEach(() => {
  db.close();
});

async function seedConversation(): Promise<string> {
  const conversation = await conversations.create(OWNER, { title: 'Rollback review' });
  await conversations.appendMessage(OWNER, conversation.id, {
    role: 'user',
    content: 'The rollback plan is approved for the release.',
    status: 'complete',
  });
  await conversations.appendMessage(OWNER, conversation.id, {
    role: 'assistant',
    content: 'I suggest keeping the rollback plan short.',
    status: 'complete',
  });
  return conversation.id;
}

describe('unified knowledge service', () => {
  it('searches approved memory, documents and previous conversations with source labels', async () => {
    await memory.create(OWNER, {
      category: 'decision',
      categoryDetail: 'project_decision',
      title: 'Rollback decision',
      content: 'The rollback plan requires a database snapshot',
      provenance: 'Owner decision',
    });
    await memory.create(OWNER, {
      category: 'decision',
      content: 'A pending rollback proposal must not leak',
      provenance: 'Suggested',
      approvalState: 'pending',
    });
    await documents.ingest({
      ownerId: OWNER,
      sourceType: 'upload',
      sourceId: 'upload-1',
      name: 'release.md',
      mimeType: 'text/markdown',
      bytes: new TextEncoder().encode('The rollback checklist includes a security review.'),
    });
    const conversationId = await seedConversation();

    const result = await knowledge.search(OWNER, 'rollback');
    expect(result.hits.some((hit) => hit.source === 'memory')).toBe(true);
    expect(result.hits.some((hit) => hit.source === 'document')).toBe(true);
    expect(result.hits.some((hit) => hit.source === 'conversation')).toBe(true);
    expect(result.hits.some((hit) => hit.excerpt.includes('pending'))).toBe(false);
    expect(
      result.hits.find(
        (hit) => hit.source === 'conversation' && hit.verification === 'assistant_unverified',
      ),
    ).toBeTruthy();
    expect(result.hits.find((hit) => hit.source === 'conversation')?.sourceRef.url).toBe(
      `/chat/${conversationId}`,
    );
    expect(result.sources.find((source) => source.kind === 'drive')?.state).toBe('blocked');
    expect(result.sources.find((source) => source.kind === 'conversation')?.count).toBe(1);
  });

  it('surfaces competing memory values instead of choosing one', async () => {
    await memory.create(OWNER, {
      category: 'decision',
      content: 'The deployment target is Vercel',
      attributes: { key: 'deployment', value: 'vercel' },
      provenance: 'Owner note',
    });
    await memory.create(OWNER, {
      category: 'decision',
      content: 'The deployment target is Fly.io',
      attributes: { key: 'deployment', value: 'fly' },
      provenance: 'Owner note',
    });
    const result = await knowledge.search(OWNER, 'deployment target');
    expect(result.conflicts.length).toBeGreaterThan(0);
    expect(result.conflicts[0]?.reason).toBe('competing_value');
    expect(result.hits).toHaveLength(2);
  });

  it('filters by source, project and excludes the current conversation', async () => {
    await memory.create(OWNER, {
      category: 'project',
      categoryDetail: 'active_project',
      content: 'A E project status is in progress',
      attributes: { project: 'A E', key: 'project_status', value: 'in progress' },
      provenance: 'Owner note',
    });
    const conversationId = await seedConversation();
    const projectOnly = await knowledge.search(OWNER, 'A E project status', {
      sources: ['project'],
      project: 'A E',
    });
    expect(projectOnly.hits).toHaveLength(1);
    expect(projectOnly.hits[0]?.source).toBe('project');
    const withoutCurrent = await knowledge.search(OWNER, 'rollback', {
      excludeConversationId: conversationId,
    });
    expect(withoutCurrent.hits.some((hit) => hit.source === 'conversation')).toBe(false);
  });

  it('reports an honest status without a vector store or connected Drive', async () => {
    const status = await knowledge.status(OWNER);
    expect(status.embeddings.operational).toBe(false);
    expect(status.embeddings.detail).toContain('lexical');
    expect(status.drive.state).toBe('unconfigured');
    expect(status.sources.find((source) => source.kind === 'memory')?.count).toBe(0);
  });

  it('isolates knowledge search by owner', async () => {
    await memory.create(OWNER, {
      category: 'reference',
      content: 'Owner-only launch codename',
      provenance: 'Owner note',
    });
    const other = await knowledge.search(OTHER, 'launch codename');
    expect(other.hits).toHaveLength(0);
    expect(other.conflicts).toHaveLength(0);
  });
});
