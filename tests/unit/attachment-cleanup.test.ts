// @vitest-environment node
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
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

let db: DatabaseSync;
let root: string;
let attachments: AttachmentRepository;
let conversations: ConversationRepository;
let ids: number;
let tick: number;

function audioBytes(): Uint8Array {
  return new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x41, 0x56, 0x45]);
}

beforeEach(async () => {
  db = openDatabase(':memory:');
  runMigrations(db);
  root = await mkdtemp(path.join(tmpdir(), 'ae-attachment-cleanup-'));
  ids = 0;
  tick = 0;
  conversations = createSqliteConversationRepository({
    db,
    now: () => new Date(Date.UTC(2026, 0, 1, 12, 0, tick++)).toISOString(),
    generateId: () => `conversation-${++ids}`,
  });
  attachments = createAttachmentRepository({
    db,
    root,
    now: () => new Date(Date.UTC(2026, 0, 1, 12, 0, tick++)).toISOString(),
    generateId: () => `attachment-${++ids}`,
  });
});

afterEach(async () => {
  db.close();
  await rm(root, { recursive: true, force: true });
});

async function storedFile(storageName: string): Promise<string> {
  const entries = await readdir(root, { recursive: true });
  const match = entries.find((entry) => String(entry).endsWith(storageName));
  if (!match) throw new Error('Stored attachment file was not found.');
  return path.join(root, String(match));
}

describe('attachment lifecycle cleanup', () => {
  it('removes files and tombstones rows when a conversation is deleted', async () => {
    const conversation = await conversations.create('owner');
    const record = await attachments.create({
      ownerId: 'owner',
      conversationId: conversation.id,
      name: 'note.txt',
      mimeType: 'text/plain',
      bytes: new TextEncoder().encode('A local note.'),
    });
    const stored = await storedFile(record.storageName);
    await readFile(stored);

    const result = await attachments.removeForConversation('owner', conversation.id);
    expect(result.attachments).toBe(1);
    expect(result.cleanup.failed).toBe(0);
    expect(await attachments.get('owner', record.id)).toBeNull();
    await expect(readFile(stored)).rejects.toThrow();
  });

  it('expires old audio according to retention and reports orphan files', async () => {
    const conversation = await conversations.create('owner');
    const record = await attachments.create({
      ownerId: 'owner',
      conversationId: conversation.id,
      name: 'voice.wav',
      mimeType: 'audio/wav',
      bytes: audioBytes(),
    });
    const stored = await storedFile(record.storageName);
    await writeFile(path.join(path.dirname(stored), 'orphan.bin'), 'unreferenced');
    db.prepare("UPDATE attachments SET created_at = '2025-01-01T00:00:00.000Z'").run();

    const report = await attachments.cleanup('owner', { audioRetentionDays: 1 });
    expect(report.expiredAudio).toBe(1);
    expect(report.orphanedFiles).toBe(1);
    expect(report.failed).toBe(0);
    expect(await attachments.get('owner', record.id)).toBeNull();
  });

  it('isolates cleanup by owner', async () => {
    const conversation = await conversations.create('owner');
    const record = await attachments.create({
      ownerId: 'owner',
      conversationId: conversation.id,
      name: 'note.txt',
      mimeType: 'text/plain',
      bytes: new TextEncoder().encode('Keep me.'),
    });
    const other = await attachments.cleanup('other-owner');
    expect(other.completed).toBe(0);
    expect(await attachments.get('owner', record.id)).not.toBeNull();
  });
});
