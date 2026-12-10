// @vitest-environment node
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { MIGRATIONS, openDatabase, runMigrations } from '@/lib/db';
import { createAttachmentRepository } from '@/lib/modules/attachments';
import { createSqliteConversationRepository } from '@/lib/modules/conversation';

const PNG = new Uint8Array(
  Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2n0cAAAAASUVORK5CYII=',
    'base64',
  ),
);

let db: DatabaseSync;
let root: string;

beforeEach(async () => {
  db = openDatabase(':memory:');
  root = await mkdtemp(path.join(tmpdir(), 'ae-video-migration-'));
});

afterEach(async () => {
  db.close();
  await rm(root, { recursive: true, force: true });
});

describe('video migration', () => {
  it('rebuilds attachments with the video kind without losing existing rows', async () => {
    const before = MIGRATIONS.filter((migration) => migration.version <= 21);
    runMigrations(db, before);
    const conversations = createSqliteConversationRepository({ db });
    const attachments = createAttachmentRepository({
      db,
      root,
      generateId: () => randomUUID(),
    });
    const conversation = await conversations.create('owner', { title: 'Existing media' });
    const existing = await attachments.create({
      ownerId: 'owner',
      conversationId: conversation.id,
      name: 'existing.png',
      mimeType: 'image/png',
      bytes: PNG,
    });

    const result = runMigrations(db);
    expect(result.applied).toEqual([22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35]);
    expect(runMigrations(db).applied).toEqual([]);

    const preserved = await attachments.get('owner', existing.id);
    expect(preserved).toMatchObject({ kind: 'image', name: 'existing.png' });
    const sql = db
      .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'attachments'")
      .get() as { sql: string };
    expect(sql.sql).toContain("'video'");
    expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
    const videoTable = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'video_projects'")
      .get() as { name: string } | undefined;
    expect(videoTable?.name).toBe('video_projects');
    const threeTable = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'three_projects'")
      .get() as { name: string } | undefined;
    expect(threeTable?.name).toBe('three_projects');
    const gameTable = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'game_projects'")
      .get() as { name: string } | undefined;
    expect(gameTable?.name).toBe('game_projects');
  });
});
