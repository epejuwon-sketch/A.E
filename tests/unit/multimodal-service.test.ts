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
import type {
  ImageEditRequest,
  ImageGenerationRequest,
  ImageGenerationResult,
  IntelligenceProvider,
  ProviderStatus,
} from '@/lib/modules/intelligence';
import { createMultimodalService, resetMultimodalServiceForTests } from '@/lib/modules/multimodal';
import { createMultimodalRepository } from '@/lib/modules/multimodal/repository';
import type { WaterflowBus } from '@/lib/modules/waterflow/bus';
import { resetEnvCache } from '@/lib/platform/env';

const OWNER = 'owner';
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x01, 0x02]);
const PNG_BASE64 = Buffer.from(PNG).toString('base64');

let db: DatabaseSync;
let root: string;
let conversations: ConversationRepository;
let attachments: AttachmentRepository;
let conversationId: string;
let ids: number;

function providerStatus(configured = true, available = true): ProviderStatus {
  return {
    id: 'gemini',
    displayName: 'Gemini',
    state: configured ? 'connected' : 'unconfigured',
    verified: configured,
    usable: available,
    detail: configured ? 'Verified' : 'Not configured',
    model: 'gemini-test',
    checkedAt: '2026-01-01T12:00:00.000Z',
    lastVerifiedAt: configured ? '2026-01-01T12:00:00.000Z' : null,
    lastFailure: null,
    modalities: [
      {
        modality: 'image',
        direction: 'output',
        state: configured && available ? 'connected' : 'implemented',
        providerSupported: true,
        configured,
        available,
        formats: ['image/png'],
        maxBytes: 10_000_000,
        maxDurationSeconds: null,
        permissions: [],
        limitations: [],
      },
    ],
  };
}

function fakeProvider(
  options: {
    configured?: boolean;
    available?: boolean;
    imageData?: string;
    emptyImage?: boolean;
  } = {},
) {
  const generationCalls: ImageGenerationRequest[] = [];
  const editCalls: ImageEditRequest[] = [];
  const provider: IntelligenceProvider = {
    id: 'gemini',
    displayName: 'Gemini',
    status: async () => providerStatus(options.configured ?? true, options.available ?? true),
    verify: async () => ({
      status: providerStatus(options.configured ?? true, options.available ?? true),
      latencyMs: 1,
    }),
    async *stream() {
      yield { type: 'done', finishReason: 'completed', usage: null };
    },
    async generate() {
      throw new Error('not used');
    },
    async generateImage(request) {
      generationCalls.push(request);
      const result: ImageGenerationResult = {
        provider: 'gemini',
        model: 'imagen-test',
        images: options.emptyImage
          ? []
          : [
              {
                mimeType: 'image/png',
                data: options.imageData ?? PNG_BASE64,
                revisedPrompt: `revised: ${request.prompt}`,
                filteredReason: null,
              },
            ],
      };
      return result;
    },
    async editImage(request) {
      editCalls.push(request);
      return {
        provider: 'gemini',
        model: 'image-edit-test',
        images: [
          {
            mimeType: 'image/png',
            data: PNG_BASE64,
            revisedPrompt: `edited: ${request.prompt}`,
            filteredReason: null,
          },
        ],
      };
    },
  };
  return { provider, generationCalls, editCalls };
}

function makeService(provider: IntelligenceProvider, bus?: WaterflowBus) {
  return createMultimodalService({
    provider,
    attachments,
    conversations,
    repository: createMultimodalRepository({ db }),
    bus: bus ?? ({ publish: async () => undefined } as never),
    now: () => new Date('2026-01-01T12:00:00.000Z'),
  });
}

beforeEach(async () => {
  process.env.GEMINI_IMAGE_EDIT_MODEL = 'gemini-2.5-flash-image';
  resetEnvCache();
  resetMultimodalServiceForTests();
  db = openDatabase(':memory:');
  runMigrations(db);
  root = await mkdtemp(path.join(tmpdir(), 'ae-multimodal-'));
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
});

afterEach(async () => {
  db.close();
  await rm(root, { recursive: true, force: true });
  delete process.env.GEMINI_IMAGE_EDIT_MODEL;
  resetEnvCache();
});

describe('multimodal image service', () => {
  it('persists real provider image bytes, message links, provenance and aspect ratio', async () => {
    const fake = fakeProvider();
    const service = makeService(fake.provider);
    const result = await service.generateImage({
      ownerId: OWNER,
      conversationId,
      prompt: 'A silver horizon',
      aspectRatio: '16:9',
      numberOfImages: 2,
      generationJobId: 'job-generate-1',
    });

    expect(fake.generationCalls).toHaveLength(1);
    expect(fake.generationCalls[0]).toMatchObject({
      prompt: 'A silver horizon',
      aspectRatio: '16:9',
      numberOfImages: 2,
    });
    expect(result.assets).toHaveLength(1);
    expect(result.assets[0]!.asset).toMatchObject({
      origin: 'generated',
      provider: 'gemini',
      model: 'imagen-test',
      prompt: 'A silver horizon',
      aspectRatio: '16:9',
      parentId: null,
      version: 1,
      generationJobId: 'job-generate-1',
    });
    expect(result.assets[0]!.asset.rootId).toBe(result.assets[0]!.asset.id);

    const detail = await conversations.get(OWNER, conversationId);
    expect(detail?.messages.map((message) => message.role)).toEqual(['user', 'assistant']);
    expect(detail?.messages[1]?.attachments?.[0]?.id).toBe(result.assets[0]!.asset.id);
    const stored = await attachments.read(OWNER, result.assets[0]!.asset.id);
    expect(stored.bytes).toEqual(PNG);

    const list = service.listMedia(OWNER, { kind: 'image', origin: 'generated' });
    expect(list.total).toBe(1);
    expect(list.items[0]?.id).toBe(result.assets[0]!.asset.id);
  });

  it('creates an edited version without overwriting the original image', async () => {
    const fake = fakeProvider();
    const service = makeService(fake.provider);
    const original = await service.generateImage({
      ownerId: OWNER,
      conversationId,
      prompt: 'Original',
      aspectRatio: '1:1',
      numberOfImages: 1,
      generationJobId: 'job-original',
    });

    const edited = await service.editImage({
      ownerId: OWNER,
      conversationId,
      prompt: 'Warmer light',
      aspectRatio: '4:3',
      numberOfImages: 1,
      sourceAttachmentId: original.assets[0]!.asset.id,
      generationJobId: 'job-edit',
    });

    expect(fake.editCalls[0]).toMatchObject({
      prompt: 'Warmer light',
      aspectRatio: '4:3',
      source: { mimeType: 'image/png', data: PNG_BASE64 },
    });
    expect(edited.assets[0]!.asset).toMatchObject({
      origin: 'edited',
      parentId: original.assets[0]!.asset.id,
      rootId: original.assets[0]!.asset.rootId,
      version: 2,
      generationJobId: 'job-edit',
    });

    const originalAfter = service.listMedia(OWNER, { origin: 'generated' });
    const editedAfter = service.listMedia(OWNER, { origin: 'edited' });
    expect(originalAfter.items[0]?.id).toBe(original.assets[0]!.asset.id);
    expect(originalAfter.items[0]?.version).toBe(1);
    expect(editedAfter.items[0]?.id).toBe(edited.assets[0]!.asset.id);
    expect(editedAfter.items[0]?.version).toBe(2);
  });

  it('refuses to fabricate an image when the provider is unavailable', async () => {
    const fake = fakeProvider({ configured: false, available: false });
    const service = makeService(fake.provider);

    await expect(
      service.generateImage({
        ownerId: OWNER,
        conversationId,
        prompt: 'Must not exist',
        aspectRatio: '1:1',
        numberOfImages: 1,
        generationJobId: 'job-blocked',
      }),
    ).rejects.toMatchObject({ status: 409 });
    expect(fake.generationCalls).toHaveLength(0);
    expect(service.listMedia(OWNER).total).toBe(0);
    const detail = await conversations.get(OWNER, conversationId);
    expect(detail?.messages).toHaveLength(0);
  });

  it('does not report success when the provider returns no image artifacts', async () => {
    const fake = fakeProvider({ emptyImage: true });
    const service = makeService(fake.provider);

    await expect(
      service.generateImage({
        ownerId: OWNER,
        conversationId,
        prompt: 'No artifact',
        aspectRatio: '1:1',
        numberOfImages: 1,
        generationJobId: 'job-empty',
      }),
    ).rejects.toMatchObject({ status: 409 });
    expect(service.listMedia(OWNER).total).toBe(0);
    const detail = await conversations.get(OWNER, conversationId);
    expect(detail?.messages.map((message) => message.role)).toEqual(['user']);
  });

  it('records a failed assistant turn instead of claiming a stored image when bytes are invalid', async () => {
    const fake = fakeProvider({ imageData: 'not-base64' });
    const service = makeService(fake.provider);

    await expect(
      service.generateImage({
        ownerId: OWNER,
        conversationId,
        prompt: 'Broken artifact',
        aspectRatio: '1:1',
        numberOfImages: 1,
        generationJobId: 'job-broken',
      }),
    ).rejects.toMatchObject({ status: 422 });
    expect(service.listMedia(OWNER).total).toBe(0);
    const detail = await conversations.get(OWNER, conversationId);
    expect(detail?.messages.map((message) => message.status)).toEqual(['complete', 'failed']);
    expect(detail?.messages[1]?.content).toContain('could not be stored');
  });

  it('does not let another owner read, rename or remove an asset', async () => {
    const fake = fakeProvider();
    const service = makeService(fake.provider);
    const result = await service.generateImage({
      ownerId: OWNER,
      conversationId,
      prompt: 'Private',
      aspectRatio: '1:1',
      numberOfImages: 1,
      generationJobId: 'job-private',
    });
    const assetId = result.assets[0]!.asset.id;

    expect(service.listMedia('other-owner').total).toBe(0);
    await expect(service.renameMedia('other-owner', assetId, 'stolen.png')).rejects.toMatchObject({
      status: 404,
    });
    expect(await service.removeMedia('other-owner', assetId)).toBe(false);
  });

  it('does not repeat a provider call for the same generation job', async () => {
    const fake = fakeProvider();
    const service = makeService(fake.provider);
    const request = {
      ownerId: OWNER,
      conversationId,
      prompt: 'Once only',
      aspectRatio: '1:1',
      numberOfImages: 1,
      generationJobId: 'job-idempotent',
    };

    const first = await service.generateImage(request);
    const second = await service.generateImage(request);

    expect(fake.generationCalls).toHaveLength(1);
    expect(second.assets[0]!.asset.id).toBe(first.assets[0]!.asset.id);
    const detail = await conversations.get(OWNER, conversationId);
    expect(detail?.messages).toHaveLength(2);
  });

  it('keeps prompts and image bytes out of Waterflow event payloads', async () => {
    const fake = fakeProvider();
    const events: unknown[] = [];
    const bus: WaterflowBus = {
      async publish(envelope) {
        events.push(envelope);
        return true;
      },
      subscribe: () => () => undefined,
      listenerCount: () => 0,
    };
    const service = makeService(fake.provider, bus);

    await service.generateImage({
      ownerId: OWNER,
      conversationId,
      prompt: 'private-prompt-marker',
      aspectRatio: '1:1',
      numberOfImages: 1,
      generationJobId: 'job-event-privacy',
    });

    const serialised = JSON.stringify(events);
    expect(serialised).toContain('multimodal.image.completed');
    expect(serialised).not.toContain('private-prompt-marker');
    expect(serialised).not.toContain(PNG_BASE64);
  });

  it('renames and soft-deletes an asset while preserving conversation text', async () => {
    const fake = fakeProvider();
    const service = makeService(fake.provider);
    const result = await service.generateImage({
      ownerId: OWNER,
      conversationId,
      prompt: 'Rename me',
      aspectRatio: '1:1',
      numberOfImages: 1,
      generationJobId: 'job-rename',
    });
    const asset = result.assets[0]!.asset;

    const renamed = await service.renameMedia(OWNER, asset.id, 'renamed.png');
    expect(renamed.name).toBe('renamed.png');
    expect(await service.removeMedia(OWNER, asset.id)).toBe(true);
    expect(service.listMedia(OWNER).total).toBe(0);
    expect((await service.status()).media.total).toBe(0);
    const detail = await conversations.get(OWNER, conversationId);
    expect(detail?.messages[0]?.content).toBe('Rename me');
    expect(detail?.messages[1]?.attachments ?? []).toEqual([]);
  });
});
