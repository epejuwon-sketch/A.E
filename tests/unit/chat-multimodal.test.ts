// @vitest-environment node
/* eslint-disable @typescript-eslint/require-await -- test doubles are intentionally synchronous. */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { openDatabase, runMigrations } from '@/lib/db';
import { createAttachmentRepository, type AttachmentRepository } from '@/lib/modules/attachments';
import {
  createSqliteConversationRepository,
  type ConversationRepository,
} from '@/lib/modules/conversation';
import {
  resetIntelligenceLimitsForTests,
  streamAssistantReply,
  type ChatEvent,
  type GenerateRequest,
  type IntelligenceProvider,
  type ProviderStatus,
} from '@/lib/modules/intelligence';

const OWNER = 'owner';
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x01, 0x02]);

let db: DatabaseSync;
let conversations: ConversationRepository;
let attachments: AttachmentRepository;
let root: string;
let conversationId: string;
let ids: number;

function status(): ProviderStatus {
  return {
    id: 'gemini',
    displayName: 'Gemini',
    state: 'connected',
    verified: true,
    usable: true,
    detail: 'Verified',
    model: 'gemini-test',
    checkedAt: '2026-01-01T12:00:00.000Z',
    lastVerifiedAt: '2026-01-01T12:00:00.000Z',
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
      capture(request);
      yield { type: 'text' as const, text: 'I can see the attached image.' };
      yield {
        type: 'done' as const,
        finishReason: 'completed',
        usage: { inputTokens: 10, outputTokens: 8, totalTokens: 18, thoughtTokens: null },
      };
    },
    async generate() {
      throw new Error('not used');
    },
  };
}

async function collect(iterable: AsyncIterable<ChatEvent>): Promise<ChatEvent[]> {
  const events: ChatEvent[] = [];
  for await (const event of iterable) events.push(event);
  return events;
}

beforeEach(async () => {
  db = openDatabase(':memory:');
  runMigrations(db);
  root = await mkdtemp(path.join(tmpdir(), 'ae-chat-multimodal-'));
  ids = 0;
  conversations = createSqliteConversationRepository({
    db,
    now: () => '2026-01-01T12:00:00.000Z',
    generateId: () => `conversation-${++ids}`,
  });
  attachments = createAttachmentRepository({
    db,
    root,
    now: () => '2026-01-01T12:00:00.000Z',
    generateId: () => `attachment-${++ids}`,
  });
  conversationId = (await conversations.create(OWNER)).id;
  resetIntelligenceLimitsForTests();
});

afterEach(async () => {
  db.close();
  await rm(root, { recursive: true, force: true });
});

describe('multimodal chat', () => {
  it('sends an image part and links the attachment to the user message', async () => {
    const attachment = await attachments.create({
      ownerId: OWNER,
      conversationId,
      name: 'layout.png',
      mimeType: 'image/png',
      bytes: PNG,
    });
    const captured: { value: GenerateRequest | null } = { value: null };
    const events = await collect(
      streamAssistantReply({
        ownerId: OWNER,
        conversationId,
        requestId: 'request-1',
        idempotencyKey: 'idempotency-1',
        content: 'Why is this layout broken?',
        attachmentIds: [attachment.id],
        attachmentRepository: attachments,
        repository: conversations,
        memoryRepository: null,
        documentRepository: null,
        provider: provider((request) => {
          captured.value = request;
        }),
      }),
    );

    expect(events.at(-1)?.type).toBe('done');
    expect(captured.value?.messages.at(-1)?.parts).toMatchObject([
      { type: 'image', mimeType: 'image/png' },
    ]);
    const detail = await conversations.get(OWNER, conversationId);
    expect(detail?.messages[0]?.content).toBe('Why is this layout broken?');
    expect(detail?.messages[0]?.attachments?.[0]?.id).toBe(attachment.id);
  });

  it('accepts an image with no typed text and supplies a bounded prompt', async () => {
    const attachment = await attachments.create({
      ownerId: OWNER,
      conversationId,
      name: 'chart.png',
      mimeType: 'image/png',
      bytes: PNG,
    });
    const captured: { value: GenerateRequest | null } = { value: null };
    const events = await collect(
      streamAssistantReply({
        ownerId: OWNER,
        conversationId,
        requestId: 'request-2',
        idempotencyKey: 'idempotency-2',
        attachmentIds: [attachment.id],
        attachmentRepository: attachments,
        repository: conversations,
        memoryRepository: null,
        documentRepository: null,
        provider: provider((request) => {
          captured.value = request;
        }),
      }),
    );
    expect(events.at(-1)?.type).toBe('done');
    expect(captured.value?.messages.at(-1)?.content).toContain('attached content');
    const detail = await conversations.get(OWNER, conversationId);
    expect(detail?.messages[0]?.attachments).toHaveLength(1);
  });

  it('reuses the original attachment when retrying an assistant reply', async () => {
    const attachment = await attachments.create({
      ownerId: OWNER,
      conversationId,
      name: 'retry.png',
      mimeType: 'image/png',
      bytes: PNG,
    });
    await collect(
      streamAssistantReply({
        ownerId: OWNER,
        conversationId,
        requestId: 'request-4',
        idempotencyKey: 'idempotency-4',
        content: 'Inspect this image',
        attachmentIds: [attachment.id],
        attachmentRepository: attachments,
        repository: conversations,
        memoryRepository: null,
        documentRepository: null,
        provider: provider(() => undefined),
      }),
    );
    const detail = await conversations.get(OWNER, conversationId);
    const assistant = detail?.messages.find((message) => message.role === 'assistant');
    expect(assistant).toBeTruthy();
    await conversations.updateMessage(OWNER, conversationId, assistant!.id, {
      status: 'failed',
      errorCode: 'test_failure',
    });
    const captured: { value: GenerateRequest | null } = { value: null };
    await collect(
      streamAssistantReply({
        ownerId: OWNER,
        conversationId,
        requestId: 'request-5',
        idempotencyKey: 'idempotency-5',
        retryOf: assistant!.id,
        attachmentRepository: attachments,
        repository: conversations,
        memoryRepository: null,
        documentRepository: null,
        provider: provider((request) => {
          captured.value = request;
        }),
      }),
    );
    expect(captured.value?.messages.at(-1)?.parts).toMatchObject([
      { type: 'image', mimeType: 'image/png' },
    ]);
  });

  it('rejects an attachment owned by a different conversation', async () => {
    const otherConversation = await conversations.create(OWNER);
    const attachment = await attachments.create({
      ownerId: OWNER,
      conversationId: otherConversation.id,
      name: 'other.png',
      mimeType: 'image/png',
      bytes: PNG,
    });
    await expect(
      collect(
        streamAssistantReply({
          ownerId: OWNER,
          conversationId,
          requestId: 'request-3',
          idempotencyKey: 'idempotency-3',
          content: 'Inspect this',
          attachmentIds: [attachment.id],
          attachmentRepository: attachments,
          repository: conversations,
          memoryRepository: null,
          documentRepository: null,
          provider: provider(() => undefined),
        }),
      ),
    ).rejects.toMatchObject({ status: 422 });
  });
});
