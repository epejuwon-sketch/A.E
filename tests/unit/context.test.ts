// @vitest-environment node
import { describe, expect, it } from 'vitest';

import { buildConversationContext } from '@/lib/modules/intelligence';
import type { ConversationMessage } from '@/lib/modules/conversation';

function message(
  id: string,
  role: ConversationMessage['role'],
  content: string,
  status: ConversationMessage['status'] = 'complete',
): ConversationMessage {
  return {
    id,
    conversationId: 'conversation',
    role,
    content,
    status,
    provider: null,
    model: null,
    requestId: null,
    sequence: Number(id.replace(/\D/g, '')) || 1,
    createdAt: '2026-12-08T12:00:00.000Z',
  };
}

describe('conversation context builder', () => {
  it('keeps recent completed turns in chronological order', () => {
    const context = buildConversationContext(
      [
        message('1', 'user', 'First'),
        message('2', 'assistant', 'First reply'),
        message('3', 'user', 'Second'),
      ],
      { maxMessages: 20, maxChars: 1000 },
    );

    expect(context).toEqual([
      { role: 'user', content: 'First', sourceMessageId: '1' },
      { role: 'assistant', content: 'First reply', sourceMessageId: '2' },
      { role: 'user', content: 'Second', sourceMessageId: '3' },
    ]);
  });

  it('excludes failed, cancelled, interrupted, pending and system turns', () => {
    const context = buildConversationContext(
      [
        message('1', 'user', 'Keep'),
        message('2', 'assistant', 'Failed reply', 'failed'),
        message('3', 'assistant', 'Stopped reply', 'cancelled'),
        message('4', 'assistant', 'Interrupted reply', 'interrupted'),
        message('5', 'assistant', 'Pending reply', 'pending'),
        message('6', 'system', 'System note'),
        message('7', 'user', 'Latest'),
      ],
      { maxMessages: 20, maxChars: 1000 },
    );

    expect(context).toEqual([
      { role: 'user', content: 'Keep', sourceMessageId: '1' },
      { role: 'user', content: 'Latest', sourceMessageId: '7' },
    ]);
  });

  it('drops older turns when the message budget is exceeded', () => {
    const context = buildConversationContext(
      [
        message('1', 'user', 'a'.repeat(40)),
        message('2', 'assistant', 'b'.repeat(40)),
        message('3', 'user', 'latest'),
      ],
      { maxMessages: 20, maxChars: 60 },
    );

    expect(context).toEqual([
      { role: 'assistant', content: 'b'.repeat(40), sourceMessageId: '2' },
      { role: 'user', content: 'latest', sourceMessageId: '3' },
    ]);
  });

  it('caps the number of messages from the newest end', () => {
    const context = buildConversationContext(
      [
        message('1', 'user', 'one'),
        message('2', 'assistant', 'two'),
        message('3', 'user', 'three'),
      ],
      { maxMessages: 2, maxChars: 1000 },
    );

    expect(context.map((entry) => entry.content)).toEqual(['two', 'three']);
  });
});
