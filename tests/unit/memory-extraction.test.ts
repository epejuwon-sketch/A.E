// @vitest-environment node
import type { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { openDatabase, runMigrations } from '@/lib/db';
import {
  applyMemoryCommand,
  createSqliteMemoryRepository,
  detectMemoryCandidates,
  detectMemoryCommand,
  type MemoryRepository,
} from '@/lib/modules/memory';

let db: DatabaseSync;
let repository: MemoryRepository;

beforeEach(() => {
  db = openDatabase(':memory:');
  runMigrations(db);
  repository = createSqliteMemoryRepository({ db });
});

afterEach(() => {
  db.close();
});

describe('memory command extraction', () => {
  it('recognises explicit remember commands and infers a category', () => {
    const command = detectMemoryCommand('Remember that my project deadline is 14 March');
    expect(command?.kind).toBe('remember');
    if (command?.kind === 'remember') {
      expect(command.candidates[0]?.content).toBe('my project deadline is 14 March');
      expect(command.candidates[0]?.approvalState).toBe('approved');
      expect(command.candidates[0]?.verificationState).toBe('explicit');
    }
  });

  it('persists explicit save commands with conversation provenance', async () => {
    const result = await applyMemoryCommand(
      'owner',
      'Remember that I prefer concise answers',
      repository,
      { conversationId: 'conversation-1', messageId: 'message-1' },
    );
    expect(result.created).toBe(1);
    const memory = (await repository.list('owner')).items[0];
    expect(memory).toMatchObject({
      category: 'preference',
      sourceType: 'conversation',
      sourceConversationId: 'conversation-1',
      sourceMessageId: 'message-1',
      approvalState: 'approved',
    });
  });

  it('does not silently persist heuristic candidates', async () => {
    const candidates = detectMemoryCandidates('I prefer dark interfaces and early flights.');
    expect(candidates.length).toBeGreaterThan(0);
    expect(candidates.every((candidate) => candidate.approvalState === 'pending')).toBe(true);
    expect((await repository.list('owner')).items).toHaveLength(0);
  });

  it('forgets matching memories only when asked', async () => {
    await repository.create('owner', {
      category: 'reference',
      content: 'The old wifi password is hunter2',
      provenance: 'Owner note',
    });
    const result = await applyMemoryCommand(
      'owner',
      'Forget the memory about wifi password',
      repository,
    );
    expect(result.removed).toBe(1);
    expect((await repository.list('owner')).items).toHaveLength(0);
  });

  it('supersedes a matching memory for explicit updates', async () => {
    await repository.create('owner', {
      category: 'project',
      content: 'The launch date is March',
      provenance: 'Owner note',
    });
    const result = await applyMemoryCommand(
      'owner',
      'Update what you remember about launch date to the launch date is April',
      repository,
    );
    expect(result.updated).toBe(1);
    const active = await repository.retrieve('owner', 'launch date');
    expect(active.records.map((record) => record.content)).toEqual(['the launch date is April']);
  });

  it('does not treat ordinary delete or update language as a memory command', () => {
    expect(detectMemoryCommand('Delete this file from the project')).toBeNull();
    expect(detectMemoryCommand('Update the deployment script')).toBeNull();
  });

  it('ignores ordinary conversation without memory intent', async () => {
    expect(detectMemoryCommand('What is the weather today?')).toBeNull();
    const result = await applyMemoryCommand('owner', 'What is the weather today?', repository);
    expect(result).toMatchObject({ created: 0, updated: 0, removed: 0, skipped: 0 });
  });
});
