// @vitest-environment node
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

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x01, 0x02]);

let db: DatabaseSync;
let conversations: ConversationRepository;
let attachments: AttachmentRepository;
let root: string;
let conversationId: string;
let ids: number;

beforeEach(async () => {
  db = openDatabase(':memory:');
  runMigrations(db);
  root = await mkdtemp(path.join(tmpdir(), 'ae-attachments-'));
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
  const conversation = await conversations.create('owner');
  conversationId = conversation.id;
});

afterEach(async () => {
  db.close();
  await rm(root, { recursive: true, force: true });
});

async function createImage(ownerId = 'owner'): Promise<string> {
  const record = await attachments.create({
    ownerId,
    conversationId,
    name: 'screen.png',
    mimeType: 'image/png',
    bytes: PNG,
  });
  return record.id;
}

describe('attachment repository', () => {
  it('stores owner-scoped bytes and produces provider image parts', async () => {
    const id = await createImage();
    const content = await attachments.read('owner', id);
    expect(content.contentType).toBe('image/png');
    expect(content.bytes).toEqual(PNG);
    const parts = await attachments.providerParts('owner', [id]);
    expect(parts[0]?.part).toMatchObject({ type: 'image', mimeType: 'image/png' });
    await expect(attachments.read('other-owner', id)).rejects.toMatchObject({ status: 404 });
  });

  it('links an attachment to its message and hydrates the conversation', async () => {
    const id = await createImage();
    const appended = await conversations.appendMessage('owner', conversationId, {
      role: 'user',
      content: 'What is wrong here?',
      status: 'complete',
    });
    expect(appended).not.toBeNull();
    await attachments.link('owner', conversationId, appended!.message.id, [id]);
    const detail = await conversations.get('owner', conversationId);
    expect(detail?.messages[0]?.attachments).toMatchObject([
      { id, kind: 'image', name: 'screen.png', url: `/api/attachments/${id}` },
    ]);
  });

  it('does not link an attachment from another conversation', async () => {
    const other = await conversations.create('owner');
    const id = await createImage();
    const appended = await conversations.appendMessage('owner', other.id, {
      role: 'user',
      content: 'Other',
      status: 'complete',
    });
    await expect(
      attachments.link('owner', other.id, appended!.message.id, [id]),
    ).rejects.toMatchObject({ status: 403 });
  });

  it('removes content and hides the record', async () => {
    const id = await createImage();
    expect(await attachments.remove('owner', id)).toBe(true);
    await expect(attachments.read('owner', id)).rejects.toMatchObject({ status: 404 });
    expect(await attachments.list('owner', conversationId)).toEqual([]);
  });
});
