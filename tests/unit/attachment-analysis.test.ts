// @vitest-environment node
/* eslint-disable @typescript-eslint/require-await -- test doubles are intentionally synchronous. */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { openDatabase, runMigrations } from '@/lib/db';
import {
  analyseAttachment,
  createAttachmentRepository,
  type AttachmentRepository,
} from '@/lib/modules/attachments';
import { createSqliteConversationRepository } from '@/lib/modules/conversation';
import type {
  GenerateRequest,
  IntelligenceProvider,
  ProviderStatus,
} from '@/lib/modules/intelligence';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x01, 0x02]);
const WEBM = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x01, 0x02]);

let db: DatabaseSync;
let attachments: AttachmentRepository;
let root: string;
let conversationId: string;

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

function provider(
  text: string,
  capture?: (request: GenerateRequest) => void,
): IntelligenceProvider {
  return {
    id: 'gemini',
    displayName: 'Gemini',
    status: async () => status(),
    verify: async () => ({ status: status(), latencyMs: 1 }),
    async *stream() {
      yield { type: 'done' as const, finishReason: 'completed', usage: null };
    },
    async generate(request) {
      capture?.(request);
      return {
        text,
        provider: 'gemini',
        model: 'gemini-test',
        usage: null,
        finishReason: 'completed',
      };
    },
  };
}

beforeEach(async () => {
  db = openDatabase(':memory:');
  runMigrations(db);
  root = await mkdtemp(path.join(tmpdir(), 'ae-attachment-analysis-'));
  const conversations = createSqliteConversationRepository({
    db,
    now: () => '2026-01-01T12:00:00.000Z',
  });
  attachments = createAttachmentRepository({
    db,
    root,
    now: () => '2026-01-01T12:00:00.000Z',
  });
  conversationId = (await conversations.create('owner')).id;
});

afterEach(async () => {
  db.close();
  await rm(root, { recursive: true, force: true });
});

describe('attachment analysis', () => {
  it('transcribes audio through the existing provider and stores the transcript', async () => {
    const record = await attachments.create({
      ownerId: 'owner',
      conversationId,
      name: 'voice.webm',
      mimeType: 'audio/webm',
      bytes: WEBM,
    });
    const captured: { value: GenerateRequest | null } = { value: null };
    const result = await analyseAttachment({
      ownerId: 'owner',
      attachmentId: record.id,
      mode: 'transcribe',
      provider: provider('Hello, this is a transcript.', (request) => {
        captured.value = request;
      }),
      repository: attachments,
    });
    expect(result.text).toBe('Hello, this is a transcript.');
    expect(captured.value?.messages[0]?.parts?.[0]).toMatchObject({
      type: 'audio',
      mimeType: 'audio/webm',
    });
    const stored = await attachments.get('owner', record.id);
    expect(stored).toMatchObject({ status: 'processed', extractionState: 'extracted' });
    expect(stored?.extractedText).toBe('Hello, this is a transcript.');
  });

  it('records image observations without mutating a project', async () => {
    const record = await attachments.create({
      ownerId: 'owner',
      conversationId,
      name: 'screen.png',
      mimeType: 'image/png',
      bytes: PNG,
    });
    const result = await analyseAttachment({
      ownerId: 'owner',
      attachmentId: record.id,
      mode: 'analyse',
      request: 'Find the layout problem.',
      provider: provider('Observation: the header overlaps the first card.'),
      repository: attachments,
    });
    expect(result.text).toContain('Observation');
    const stored = await attachments.get('owner', record.id);
    expect(stored?.metadata.analysis).toContain('header overlaps');
  });

  it('refuses to transcribe a non-audio attachment', async () => {
    const record = await attachments.create({
      ownerId: 'owner',
      conversationId,
      name: 'screen.png',
      mimeType: 'image/png',
      bytes: PNG,
    });
    await expect(
      analyseAttachment({
        ownerId: 'owner',
        attachmentId: record.id,
        mode: 'transcribe',
        provider: provider('not used'),
        repository: attachments,
      }),
    ).rejects.toMatchObject({ status: 422 });
  });
});
