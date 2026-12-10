import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { openDatabase, runMigrations } from '@/lib/db';
import { ValidationError } from '@/lib/platform/errors';
import {
  createSqliteConversationRepository,
  type ConversationRepository,
} from '@/lib/modules/conversation';

const OWNER = 'owner';
const OTHER = 'someone-else';

let db: DatabaseSync;
let repository: ConversationRepository;
let tick: number;
let idCounter: number;

beforeEach(() => {
  db = openDatabase(':memory:');
  runMigrations(db);
  tick = 0;
  idCounter = 0;
  repository = createSqliteConversationRepository({
    db,
    now: () => new Date(Date.UTC(2026, 0, 1, 0, 0, tick++)).toISOString(),
    generateId: () => `id-${++idCounter}`,
  });
});

afterEach(() => {
  db.close();
});

describe('conversation creation and listing', () => {
  it('creates a conversation with honest empty metadata', async () => {
    const conversation = await repository.create(OWNER);

    expect(conversation).toMatchObject({
      title: 'New conversation',
      messageCount: 0,
      saved: false,
      preview: null,
      lastMessageAt: null,
    });
    expect(conversation.createdAt).toBe(conversation.updatedAt);
  });

  it('lists newest first and reports the repository as ready', async () => {
    const first = await repository.create(OWNER, { title: 'First' });
    const second = await repository.create(OWNER, { title: 'Second' });

    const page = await repository.list(OWNER);
    expect(page.items.map((item) => item.id)).toEqual([second.id, first.id]);
    expect(page.nextCursor).toBeNull();

    await expect(repository.describe()).resolves.toMatchObject({
      state: 'ready',
      driver: 'sqlite',
    });
  });

  it('paginates with a keyset cursor without duplicates', async () => {
    const created = [];
    for (let index = 0; index < 5; index += 1) {
      created.push(await repository.create(OWNER, { title: `Conversation ${index}` }));
    }

    const firstPage = await repository.list(OWNER, { limit: 2 });
    expect(firstPage.items).toHaveLength(2);
    expect(firstPage.nextCursor).not.toBeNull();

    const secondPage = await repository.list(OWNER, {
      limit: 2,
      cursor: firstPage.nextCursor,
    });
    const thirdPage = await repository.list(OWNER, { limit: 2, cursor: secondPage.nextCursor });

    const ids = [...firstPage.items, ...secondPage.items, ...thirdPage.items].map(
      (item) => item.id,
    );
    expect(new Set(ids).size).toBe(5);
    expect(thirdPage.nextCursor).toBeNull();
  });

  it('rejects an invalid cursor instead of silently restarting', async () => {
    await expect(repository.list(OWNER, { cursor: 'not-a-cursor' })).rejects.toBeInstanceOf(
      ValidationError,
    );
  });
});

describe('messages', () => {
  it('persists ordered messages and derives a title from the first user message', async () => {
    const conversation = await repository.create(OWNER);
    const first = await repository.appendMessage(OWNER, conversation.id, {
      role: 'user',
      content: '  Plan my week around three priorities.  ',
    });
    const second = await repository.appendMessage(OWNER, conversation.id, {
      role: 'user',
      content: 'Second message',
    });

    expect(first?.message.sequence).toBe(1);
    expect(first?.message.content).toBe('Plan my week around three priorities.');
    expect(second?.message.sequence).toBe(2);
    expect(first?.conversation.title).toBe('Plan my week around three priorities.');
    expect(first?.conversation.messageCount).toBe(1);
    expect(second?.conversation.messageCount).toBe(2);
    expect(second?.conversation.preview).toBe('Second message');
    expect(second?.conversation.lastMessageAt).not.toBeNull();
  });

  it('keeps an explicit title when the owner renamed the conversation', async () => {
    const conversation = await repository.create(OWNER);
    await repository.rename(OWNER, conversation.id, 'Weekly planning');
    const result = await repository.appendMessage(OWNER, conversation.id, {
      role: 'user',
      content: 'A message that should not retitle the conversation',
    });

    expect(result?.conversation.title).toBe('Weekly planning');
  });

  it('loads messages in sequence order', async () => {
    const conversation = await repository.create(OWNER);
    await repository.appendMessage(OWNER, conversation.id, { role: 'user', content: 'One' });
    await repository.appendMessage(OWNER, conversation.id, { role: 'user', content: 'Two' });

    const detail = await repository.get(OWNER, conversation.id);
    expect(detail?.messages.map((message) => message.content)).toEqual(['One', 'Two']);
    expect(detail?.messages.map((message) => message.sequence)).toEqual([1, 2]);
  });

  it('validates message content', async () => {
    const conversation = await repository.create(OWNER);
    await expect(
      repository.appendMessage(OWNER, conversation.id, { role: 'user', content: '   ' }),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      repository.appendMessage(OWNER, conversation.id, {
        role: 'user',
        content: 'x'.repeat(32001),
      }),
    ).rejects.toBeInstanceOf(ValidationError);
  });
});

describe('ownership boundaries', () => {
  it('never exposes another owner’s conversation', async () => {
    const conversation = await repository.create(OWNER);
    await repository.appendMessage(OWNER, conversation.id, { role: 'user', content: 'Private' });

    expect((await repository.list(OTHER)).items).toEqual([]);
    expect(await repository.get(OTHER, conversation.id)).toBeNull();
    expect(
      await repository.appendMessage(OTHER, conversation.id, { role: 'user', content: 'Intruder' }),
    ).toBeNull();
    expect(await repository.rename(OTHER, conversation.id, 'Hijacked')).toBeNull();
    expect(await repository.setSaved(OTHER, conversation.id, true)).toBeNull();
    expect(await repository.remove(OTHER, conversation.id)).toBe(false);

    const detail = await repository.get(OWNER, conversation.id);
    expect(detail?.messages).toHaveLength(1);
    expect(detail?.title).not.toBe('Hijacked');
  });
});

describe('saved conversations', () => {
  it('saves and unsaves without reordering history', async () => {
    const conversation = await repository.create(OWNER);
    const saved = await repository.setSaved(OWNER, conversation.id, true);

    expect(saved?.saved).toBe(true);
    expect((await repository.list(OWNER, { savedOnly: true })).items).toHaveLength(1);

    const unsaved = await repository.setSaved(OWNER, conversation.id, false);
    expect(unsaved?.saved).toBe(false);
    expect((await repository.list(OWNER, { savedOnly: true })).items).toHaveLength(0);
  });
});

describe('deletion', () => {
  it('removes messages and invalidates the conversation', async () => {
    const conversation = await repository.create(OWNER);
    await repository.appendMessage(OWNER, conversation.id, { role: 'user', content: 'Delete me' });

    await expect(repository.remove(OWNER, conversation.id)).resolves.toBe(true);

    expect(await repository.get(OWNER, conversation.id)).toBeNull();
    expect((await repository.list(OWNER)).items).toEqual([]);

    const remaining = db
      .prepare('SELECT COUNT(*) AS count FROM messages WHERE conversation_id = ?')
      .get(conversation.id) as { count: number };
    expect(Number(remaining.count)).toBe(0);

    const tombstone = db
      .prepare('SELECT title, deleted_at FROM conversations WHERE id = ?')
      .get(conversation.id) as { title: string; deleted_at: string | null };
    expect(tombstone.title).toBe('');
    expect(tombstone.deleted_at).not.toBeNull();

    await expect(repository.remove(OWNER, conversation.id)).resolves.toBe(false);
  });
});

describe('durability', () => {
  it('survives closing and reopening the database file', async () => {
    const directory = mkdtempSync(path.join(tmpdir(), 'ae-conversations-'));
    const file = path.join(directory, 'a-e.db');

    try {
      const first = openDatabase(file);
      runMigrations(first);
      const firstRepository = createSqliteConversationRepository({ db: first });
      const conversation = await firstRepository.create(OWNER, { title: 'Durable' });
      await firstRepository.appendMessage(OWNER, conversation.id, {
        role: 'user',
        content: 'Still here after a restart',
      });
      first.close();

      const second = openDatabase(file);
      const secondRepository = createSqliteConversationRepository({ db: second });
      const restored = await secondRepository.get(OWNER, conversation.id);

      expect(restored?.title).toBe('Durable');
      expect(restored?.messages).toHaveLength(1);
      expect(restored?.messages[0]?.content).toBe('Still here after a restart');
      second.close();
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});

describe('streaming message lifecycle', () => {
  it('creates and finalizes a pending assistant reply with usage metadata', async () => {
    const conversation = await repository.create(OWNER);
    const pending = await repository.appendMessage(OWNER, conversation.id, {
      role: 'assistant',
      content: '',
      status: 'pending',
      provider: 'gemini',
      model: 'gemini-3.8-flash',
      requestId: 'request-1',
    });

    expect(pending?.message.status).toBe('pending');
    expect(pending?.message.content).toBe('');
    expect(pending?.conversation.preview).toBeNull();

    const updated = await repository.updateMessage(OWNER, conversation.id, pending!.message.id, {
      content: 'Hello from Gemini.',
      status: 'complete',
      inputTokens: 12,
      outputTokens: 4,
      finishReason: 'completed',
    });

    expect(updated?.message).toMatchObject({
      content: 'Hello from Gemini.',
      status: 'complete',
      inputTokens: 12,
      outputTokens: 4,
      finishReason: 'completed',
      errorCode: null,
    });
    expect(updated?.conversation.preview).toBe('Hello from Gemini.');
  });

  it('finds a reply by idempotency key within the owner boundary', async () => {
    const conversation = await repository.create(OWNER);
    await repository.appendMessage(OWNER, conversation.id, {
      role: 'assistant',
      content: '',
      status: 'pending',
      requestId: 'stable-key',
    });

    const found = await repository.findMessageByRequestId(OWNER, conversation.id, 'stable-key');
    expect(found?.requestId).toBe('stable-key');
    expect(
      await repository.findMessageByRequestId(OTHER, conversation.id, 'stable-key'),
    ).toBeNull();
    expect(await repository.findMessageByRequestId(OWNER, conversation.id, 'other-key')).toBeNull();
  });

  it('marks stale pending assistant messages interrupted', async () => {
    const conversation = await repository.create(OWNER);
    await repository.appendMessage(OWNER, conversation.id, {
      role: 'assistant',
      content: '',
      status: 'pending',
      requestId: 'stale-key',
    });

    const changed = await repository.reconcilePendingMessages(
      OWNER,
      conversation.id,
      new Date(Date.UTC(2027, 0, 1)).toISOString(),
    );
    expect(changed).toBe(1);

    const detail = await repository.get(OWNER, conversation.id);
    expect(detail?.messages[0]).toMatchObject({
      status: 'interrupted',
      finishReason: 'interrupted',
      errorCode: 'interrupted',
    });
  });

  it('rejects empty changes and protects ownership on updates', async () => {
    const conversation = await repository.create(OWNER);
    const appended = await repository.appendMessage(OWNER, conversation.id, {
      role: 'assistant',
      content: 'Partial',
      status: 'failed',
    });

    await expect(
      repository.updateMessage(OWNER, conversation.id, appended!.message.id, {}),
    ).rejects.toBeInstanceOf(ValidationError);
    expect(
      await repository.updateMessage(OTHER, conversation.id, appended!.message.id, {
        status: 'complete',
      }),
    ).toBeNull();
  });
});

describe('conversation knowledge search', () => {
  it('finds owner messages with honest role verification labels', async () => {
    const conversation = await repository.create(OWNER, { title: 'Release review' });
    await repository.appendMessage(OWNER, conversation.id, {
      role: 'user',
      content: 'The rollback plan is approved.',
    });
    await repository.appendMessage(OWNER, conversation.id, {
      role: 'assistant',
      content: 'I suggest keeping the rollback plan short.',
    });
    const hits = await repository.searchMessages(OWNER, 'rollback plan');
    expect(hits).toHaveLength(2);
    expect(hits.find((hit) => hit.role === 'user')?.verification).toBe('user_stated');
    expect(hits.find((hit) => hit.role === 'assistant')?.verification).toBe('assistant_unverified');
    expect(await repository.searchMessages(OTHER, 'rollback plan')).toHaveLength(0);
  });

  it('excludes deleted conversations and respects the result limit', async () => {
    const conversation = await repository.create(OWNER, { title: 'Temporary' });
    await repository.appendMessage(OWNER, conversation.id, {
      role: 'user',
      content: 'A temporary note about the launch.',
    });
    expect(await repository.searchMessages(OWNER, 'temporary launch', 1)).toHaveLength(1);
    await repository.remove(OWNER, conversation.id);
    expect(await repository.searchMessages(OWNER, 'temporary launch')).toHaveLength(0);
  });
});
