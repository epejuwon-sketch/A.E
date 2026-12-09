// @vitest-environment node
import type { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { openDatabase, runMigrations } from '@/lib/db';
import {
  createSqliteConversationRepository,
  type ConversationRepository,
} from '@/lib/modules/conversation';
import {
  IntelligenceProviderError,
  resetIntelligenceLimitsForTests,
  streamAssistantReply,
  type ChatEvent,
  type GenerateRequest,
  type IntelligenceProvider,
  type ProviderStatus,
} from '@/lib/modules/intelligence';
import type { WaterflowBus, WaterflowEnvelope } from '@/lib/modules/waterflow';
import { ConflictError } from '@/lib/platform/errors';

const OWNER = 'owner';

let db: DatabaseSync;
let repository: ConversationRepository;
let tick: number;
let idCounter: number;
let published: WaterflowEnvelope[];
let bus: WaterflowBus;

function connectedStatus(overrides: Partial<ProviderStatus> = {}): ProviderStatus {
  return {
    id: 'gemini',
    displayName: 'Gemini',
    state: 'connected',
    verified: true,
    usable: true,
    detail: 'Gemini gemini-test is verified and usable.',
    model: 'gemini-test',
    checkedAt: '2026-12-08T12:00:00.000Z',
    lastVerifiedAt: '2026-12-08T12:00:00.000Z',
    lastFailure: null,
    ...overrides,
  };
}

function fakeProvider(
  steps: Array<string | Error>,
  options: { status?: ProviderStatus; capture?: (request: GenerateRequest) => void } = {},
): IntelligenceProvider & { streamCalls: number } {
  const provider = {
    id: 'gemini' as const,
    displayName: 'Gemini',
    streamCalls: 0,
    status: async () => {
      await Promise.resolve();
      return options.status ?? connectedStatus();
    },
    verify: async () => {
      await Promise.resolve();
      return { status: connectedStatus(), latencyMs: 1 };
    },
    async *stream(request: GenerateRequest) {
      await Promise.resolve();
      provider.streamCalls += 1;
      options.capture?.(request);
      for (const step of steps) {
        if (request.signal?.aborted) throw new IntelligenceProviderError('cancelled');
        if (step instanceof Error) throw step;
        yield { type: 'text' as const, text: step };
      }
      yield {
        type: 'done' as const,
        finishReason: 'completed',
        usage: { inputTokens: 7, outputTokens: 3, totalTokens: 10, thoughtTokens: null },
      };
    },
    async generate() {
      await Promise.resolve();
      throw new Error('not used');
    },
  };
  return provider;
}

async function collect(iterable: AsyncIterable<ChatEvent>): Promise<ChatEvent[]> {
  const events: ChatEvent[] = [];
  for await (const event of iterable) events.push(event);
  return events;
}

beforeEach(() => {
  db = openDatabase(':memory:');
  runMigrations(db);
  tick = 0;
  idCounter = 0;
  repository = createSqliteConversationRepository({
    db,
    now: () => new Date(Date.UTC(2026, 11, 8, 12, 0, tick++)).toISOString(),
    generateId: () => `id-${++idCounter}`,
  });
  published = [];
  bus = {
    publish: async (envelope) => {
      await Promise.resolve();
      published.push(envelope);
      return true;
    },
    subscribe: () => () => undefined,
    listenerCount: () => 0,
  };
  resetIntelligenceLimitsForTests();
});

afterEach(() => {
  db.close();
  resetIntelligenceLimitsForTests();
});

describe('streamed assistant replies', () => {
  it('persists one user turn and one complete assistant turn with usage', async () => {
    const conversation = await repository.create(OWNER);
    const provider = fakeProvider(['Hello', ' world']);

    const events = await collect(
      streamAssistantReply({
        ownerId: OWNER,
        conversationId: conversation.id,
        requestId: 'request-1',
        idempotencyKey: 'key-1',
        content: 'Say hello',
        repository,
        provider,
        bus,
      }),
    );

    expect(events.map((event) => event.type)).toEqual(['start', 'delta', 'delta', 'done']);
    expect(events.filter((event) => event.type === 'delta')).toEqual([
      { type: 'delta', text: 'Hello' },
      { type: 'delta', text: ' world' },
    ]);

    const detail = await repository.get(OWNER, conversation.id);
    expect(detail?.messages).toHaveLength(2);
    expect(detail?.messages[0]).toMatchObject({ role: 'user', content: 'Say hello' });
    expect(detail?.messages[1]).toMatchObject({
      role: 'assistant',
      content: 'Hello world',
      status: 'complete',
      provider: 'gemini',
      model: 'gemini-test',
      requestId: 'key-1',
      inputTokens: 7,
      outputTokens: 3,
      finishReason: 'completed',
    });

    const topics = published.map((envelope) => envelope.topic);
    expect(topics).toContain('intelligence.requested');
    expect(topics).toContain('intelligence.started');
    expect(topics).toContain('intelligence.chunk_received');
    expect(topics).toContain('intelligence.completed');
    expect(topics).toContain('conversation.message.created');
  });

  it('sends bounded context and excludes failed assistant turns', async () => {
    const conversation = await repository.create(OWNER);
    await repository.appendMessage(OWNER, conversation.id, {
      role: 'user',
      content: 'Earlier question',
    });
    await repository.appendMessage(OWNER, conversation.id, {
      role: 'assistant',
      content: 'Earlier answer',
      status: 'complete',
    });
    await repository.appendMessage(OWNER, conversation.id, {
      role: 'assistant',
      content: 'Poisoned failed answer',
      status: 'failed',
    });

    let captured: GenerateRequest | null = null;
    const provider = fakeProvider(['Answer'], {
      capture: (request) => {
        captured = request;
      },
    });

    await collect(
      streamAssistantReply({
        ownerId: OWNER,
        conversationId: conversation.id,
        requestId: 'request-2',
        idempotencyKey: 'key-2',
        content: 'New question',
        repository,
        provider,
        bus,
      }),
    );

    expect(captured).not.toBeNull();
    expect(captured!.messages.map(({ role, content }) => ({ role, content }))).toEqual([
      { role: 'user', content: 'Earlier question' },
      { role: 'assistant', content: 'Earlier answer' },
      { role: 'user', content: 'New question' },
    ]);
    expect(captured!.systemInstruction).toContain('You are A E');
  });

  it('prevents duplicate assistant messages for a repeated idempotency key', async () => {
    const conversation = await repository.create(OWNER);
    const provider = fakeProvider(['Only once']);
    const options = {
      ownerId: OWNER,
      conversationId: conversation.id,
      requestId: 'request-3',
      idempotencyKey: 'key-3',
      content: 'Hello',
      repository,
      provider,
      bus,
    };

    await collect(streamAssistantReply(options));
    const second = await collect(streamAssistantReply(options));

    expect(second).toHaveLength(1);
    expect(second[0]).toMatchObject({ type: 'done', replayed: true });
    expect(provider.streamCalls).toBe(1);
    const detail = await repository.get(OWNER, conversation.id);
    expect(detail?.messages.filter((message) => message.role === 'assistant')).toHaveLength(1);
    expect(detail?.messages.filter((message) => message.role === 'user')).toHaveLength(1);
  });

  it('preserves partial text and a safe failure state', async () => {
    const conversation = await repository.create(OWNER);
    const provider = fakeProvider([
      'Partial answer',
      new IntelligenceProviderError('rate_limited'),
    ]);

    const events = await collect(
      streamAssistantReply({
        ownerId: OWNER,
        conversationId: conversation.id,
        requestId: 'request-4',
        idempotencyKey: 'key-4',
        content: 'Hello',
        repository,
        provider,
        bus,
      }),
    );

    const failure = events.at(-1);
    expect(failure).toMatchObject({
      type: 'error',
      code: 'rate_limited',
      retryable: true,
    });
    expect(failure && 'message' in failure ? failure.message : '').not.toContain('key');

    const detail = await repository.get(OWNER, conversation.id);
    expect(detail?.messages[1]).toMatchObject({
      role: 'assistant',
      content: 'Partial answer',
      status: 'failed',
      errorCode: 'rate_limited',
      finishReason: 'rate_limited',
    });
  });

  it('marks a cancelled stream as stopped with its partial text', async () => {
    const conversation = await repository.create(OWNER);
    const controller = new AbortController();
    const provider: IntelligenceProvider = {
      id: 'gemini',
      displayName: 'Gemini',
      status: async () => {
        await Promise.resolve();
        return connectedStatus();
      },
      verify: async () => {
        await Promise.resolve();
        return { status: connectedStatus(), latencyMs: 1 };
      },
      async *stream(request) {
        await Promise.resolve();
        yield { type: 'text', text: 'Partial' };
        controller.abort();
        if (request.signal?.aborted) throw new IntelligenceProviderError('cancelled');
      },
      async generate() {
        await Promise.resolve();
        throw new Error('not used');
      },
    };

    const events = await collect(
      streamAssistantReply({
        ownerId: OWNER,
        conversationId: conversation.id,
        requestId: 'request-5',
        idempotencyKey: 'key-5',
        content: 'Hello',
        signal: controller.signal,
        repository,
        provider,
        bus,
      }),
    );

    expect(events.at(-1)).toMatchObject({ type: 'cancelled' });
    const detail = await repository.get(OWNER, conversation.id);
    expect(detail?.messages[1]).toMatchObject({
      content: 'Partial',
      status: 'cancelled',
      errorCode: 'cancelled',
    });
  });

  it('retries a failed reply without duplicating the user message', async () => {
    const conversation = await repository.create(OWNER);
    const user = await repository.appendMessage(OWNER, conversation.id, {
      role: 'user',
      content: 'Original prompt',
    });
    const failed = await repository.appendMessage(OWNER, conversation.id, {
      role: 'assistant',
      content: 'Partial failure',
      status: 'failed',
      requestId: 'old-key',
    });

    const events = await collect(
      streamAssistantReply({
        ownerId: OWNER,
        conversationId: conversation.id,
        requestId: 'request-6',
        idempotencyKey: 'new-key',
        retryOf: failed!.message.id,
        repository,
        provider: fakeProvider(['Recovered']),
        bus,
      }),
    );

    expect(events.at(-1)).toMatchObject({ type: 'done' });
    const detail = await repository.get(OWNER, conversation.id);
    expect(detail?.messages.filter((message) => message.role === 'user')).toHaveLength(1);
    expect(detail?.messages.at(-1)).toMatchObject({
      role: 'assistant',
      content: 'Recovered',
      status: 'complete',
    });
    expect(detail?.messages[0]?.id).toBe(user!.message.id);
  });

  it('rejects a concurrent generation before storing a second prompt', async () => {
    const conversation = await repository.create(OWNER);
    const slowProvider: IntelligenceProvider = {
      id: 'gemini',
      displayName: 'Gemini',
      status: async () => {
        await Promise.resolve();
        return connectedStatus();
      },
      verify: async () => {
        await Promise.resolve();
        return { status: connectedStatus(), latencyMs: 1 };
      },
      async *stream() {
        await Promise.resolve();
        yield { type: 'text', text: 'Working' };
        await new Promise((resolve) => setTimeout(resolve, 25));
        yield {
          type: 'done',
          finishReason: 'completed',
          usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2, thoughtTokens: null },
        };
      },
      async generate() {
        await Promise.resolve();
        throw new Error('not used');
      },
    };

    const first = streamAssistantReply({
      ownerId: OWNER,
      conversationId: conversation.id,
      requestId: 'request-first',
      idempotencyKey: 'key-first',
      content: 'First prompt',
      repository,
      provider: slowProvider,
      bus,
    })[Symbol.asyncIterator]();
    await first.next();

    await expect(
      collect(
        streamAssistantReply({
          ownerId: OWNER,
          conversationId: conversation.id,
          requestId: 'request-second',
          idempotencyKey: 'key-second',
          content: 'Second prompt',
          repository,
          provider: slowProvider,
          bus,
        }),
      ),
    ).rejects.toBeInstanceOf(ConflictError);

    const detail = await repository.get(OWNER, conversation.id);
    expect(detail?.messages.filter((message) => message.role === 'user')).toHaveLength(1);
    expect(detail?.messages.find((message) => message.role === 'user')?.content).toBe(
      'First prompt',
    );

    await first.return(undefined);
  });

  it('refuses to append anything when the provider is not usable', async () => {
    const conversation = await repository.create(OWNER);

    await expect(
      collect(
        streamAssistantReply({
          ownerId: OWNER,
          conversationId: conversation.id,
          requestId: 'request-7',
          idempotencyKey: 'key-7',
          content: 'Hello',
          repository,
          provider: fakeProvider(['Nope'], {
            status: connectedStatus({
              state: 'configured_unverified',
              verified: false,
              usable: false,
            }),
          }),
          bus,
        }),
      ),
    ).rejects.toBeInstanceOf(ConflictError);

    const detail = await repository.get(OWNER, conversation.id);
    expect(detail?.messages).toHaveLength(0);
  });

  it('fails an empty provider response instead of storing a blank reply', async () => {
    const conversation = await repository.create(OWNER);
    const events = await collect(
      streamAssistantReply({
        ownerId: OWNER,
        conversationId: conversation.id,
        requestId: 'request-8',
        idempotencyKey: 'key-8',
        content: 'Hello',
        repository,
        provider: fakeProvider([]),
        bus,
      }),
    );

    expect(events.at(-1)).toMatchObject({ type: 'error', code: 'invalid_response' });
    const detail = await repository.get(OWNER, conversation.id);
    expect(detail?.messages[1]).toMatchObject({ status: 'failed', content: '' });
  });
});
