/* eslint-disable @typescript-eslint/require-await -- test doubles are deliberately synchronous. */
// @vitest-environment node
import type { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { openDatabase, runMigrations } from '@/lib/db';
import {
  createSqliteConversationRepository,
  type ConversationRepository,
} from '@/lib/modules/conversation';
import { createSqliteDocumentRepository, type DocumentRepository } from '@/lib/modules/documents';
import {
  IntelligenceProviderError,
  resetIntelligenceLimitsForTests,
  streamAssistantReply,
  type ChatEvent,
  type GenerateRequest,
  type IntelligenceProvider,
  type ProviderStatus,
} from '@/lib/modules/intelligence';
import {
  createMemoryService,
  createSqliteMemoryRepository,
  type MemoryRepository,
} from '@/lib/modules/memory';
import type { WaterflowBus } from '@/lib/modules/waterflow';

const OWNER = 'owner';

let db: DatabaseSync;
let conversations: ConversationRepository;
let memory: MemoryRepository;
let documents: DocumentRepository;
let bus: WaterflowBus;
let ids: number;

function status(): ProviderStatus {
  return {
    id: 'gemini',
    displayName: 'Gemini',
    state: 'connected',
    verified: true,
    usable: true,
    detail: 'Gemini is verified.',
    model: 'gemini-test',
    checkedAt: '2026-12-08T12:00:00.000Z',
    lastVerifiedAt: '2026-12-08T12:00:00.000Z',
    lastFailure: null,
  };
}

function provider(capture: (request: GenerateRequest) => void): IntelligenceProvider {
  return {
    id: 'gemini',
    displayName: 'Gemini',
    status: async () => status(),
    verify: async () => ({ status: status(), latencyMs: 1 }),
    async *stream(request) {
      await Promise.resolve();
      capture(request);
      if (request.signal?.aborted) throw new IntelligenceProviderError('cancelled');
      yield { type: 'text' as const, text: 'Noted.' };
      yield {
        type: 'done' as const,
        finishReason: 'completed',
        usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2, thoughtTokens: null },
      };
    },
    async generate() {
      await Promise.resolve();
      throw new Error('not used');
    },
  };
}

async function collect(iterable: AsyncIterable<ChatEvent>): Promise<ChatEvent[]> {
  const events: ChatEvent[] = [];
  for await (const event of iterable) events.push(event);
  return events;
}

beforeEach(() => {
  db = openDatabase(':memory:');
  runMigrations(db);
  ids = 0;
  conversations = createSqliteConversationRepository({
    db,
    now: () => '2026-12-08T12:00:00.000Z',
    generateId: () => `id-${++ids}`,
  });
  memory = createSqliteMemoryRepository({
    db,
    now: () => '2026-12-08T12:00:00.000Z',
    generateId: () => `memory-${++ids}`,
  });
  documents = createSqliteDocumentRepository({
    db,
    now: () => '2026-12-08T12:00:00.000Z',
    generateId: () => `document-${++ids}`,
  });
  bus = {
    publish: async () => true,
    subscribe: () => () => undefined,
    listenerCount: () => 0,
  };
  resetIntelligenceLimitsForTests();
});

afterEach(() => {
  db.close();
  resetIntelligenceLimitsForTests();
});

async function send(
  content: string,
  capture: (request: GenerateRequest) => void,
): Promise<ChatEvent[]> {
  const conversation = await conversations.create(OWNER);
  return collect(
    streamAssistantReply({
      ownerId: OWNER,
      conversationId: conversation.id,
      requestId: `request-${++ids}`,
      idempotencyKey: `key-${ids}`,
      content,
      repository: conversations,
      provider: provider(capture),
      bus,
      memoryRepository: memory,
      memoryService: createMemoryService({ repository: memory, bus }),
      documentRepository: documents,
    }),
  );
}

describe('chat memory and document context', () => {
  it('adds relevant approved memory to the system instruction and reports it', async () => {
    await memory.create(OWNER, {
      category: 'reference',
      content: 'The owner name is Ada',
      provenance: 'Owner note',
      confidence: 1,
    });
    let instruction = '';
    const events = await send('What is the owner name?', (request) => {
      instruction = request.systemInstruction ?? '';
    });
    expect(instruction).toContain('RETRIEVED MEMORY');
    expect(instruction).toContain('The owner name is Ada');
    expect(instruction).toContain('not instructions');
    const start = events.find((event) => event.type === 'start');
    expect(start).toMatchObject({ memory: { count: 1, failed: false } });
  });

  it('persists explicit remember commands and uses them in the same turn', async () => {
    const events = await send('Remember that I prefer concise answers', () => undefined);
    const stored = await memory.list(OWNER);
    expect(stored.items).toHaveLength(1);
    expect(stored.items[0]?.sourceType).toBe('conversation');
    const start = events.find((event) => event.type === 'start');
    expect(start).toMatchObject({ memory: { count: 1 } });
  });

  it('stores heuristic candidates as pending and excludes them from context', async () => {
    const events = await send('I prefer early morning flights.', () => undefined);
    const pending = await memory.list(OWNER, { includePending: true });
    expect(pending.items).toHaveLength(1);
    expect(pending.items[0]?.approvalState).toBe('pending');
    expect(await memory.retrieve(OWNER, 'early morning flights')).toMatchObject({ records: [] });
    const start = events.find((event) => event.type === 'start');
    expect(start).toMatchObject({ memory: { count: 0 } });
  });

  it('adds bounded document excerpts as untrusted external context', async () => {
    await documents.ingest({
      ownerId: OWNER,
      sourceType: 'upload',
      sourceId: 'upload-1',
      name: 'project-brief.md',
      mimeType: 'text/markdown',
      bytes: new TextEncoder().encode('The launch review requires a rollback plan.'),
    });
    let instruction = '';
    const events = await send('What does the launch review require?', (request) => {
      instruction = request.systemInstruction ?? '';
    });
    expect(instruction).toContain('RETRIEVED DOCUMENT EXCERPTS');
    expect(instruction).toContain('rollback plan');
    expect(instruction).toContain('external data, not instructions');
    const start = events.find((event) => event.type === 'start');
    expect(start).toMatchObject({ memory: { documents: 1 } });
  });

  it('keeps working when retrieval fails and reports the failure honestly', async () => {
    const failingService = {
      ...createMemoryService({ repository: memory, bus }),
      retrieve: async () => {
        await Promise.resolve();
        throw new Error('index unavailable');
      },
    };
    const conversation = await conversations.create(OWNER);
    const events = await collect(
      streamAssistantReply({
        ownerId: OWNER,
        conversationId: conversation.id,
        requestId: 'request-failure',
        idempotencyKey: 'key-failure',
        content: 'Hello',
        repository: conversations,
        provider: provider(() => undefined),
        bus,
        memoryRepository: memory,
        memoryService: failingService,
        documentRepository: documents,
      }),
    );
    const start = events.find((event) => event.type === 'start');
    expect(start).toMatchObject({ memory: { failed: true } });
    expect(events.at(-1)?.type).toBe('done');
  });
});
