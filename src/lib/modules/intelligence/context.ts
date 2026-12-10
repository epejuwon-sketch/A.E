import type { ConversationMessage } from '@/lib/modules/conversation';

import type { ProviderMessage } from './types';

export interface ContextLimits {
  maxMessages: number;
  maxChars: number;
}

export const DEFAULT_CONTEXT_LIMITS: ContextLimits = {
  maxMessages: 20,
  maxChars: 24_000,
};

/**
 * Builds recent, owner-scoped conversation context. Failed, cancelled and
 * pending assistant turns are excluded so they cannot poison a later answer.
 */
export function buildConversationContext(
  messages: readonly ConversationMessage[],
  limits: ContextLimits = DEFAULT_CONTEXT_LIMITS,
): ProviderMessage[] {
  const eligible = messages.filter(
    (message) =>
      (message.role === 'user' || message.role === 'assistant') &&
      message.status === 'complete' &&
      message.content.trim().length > 0,
  );

  const selected: ConversationMessage[] = [];
  let characters = 0;

  for (let index = eligible.length - 1; index >= 0; index -= 1) {
    const message = eligible[index];
    if (!message) continue;
    if (selected.length >= limits.maxMessages) break;

    const remaining = limits.maxChars - characters;
    if (message.content.length > remaining) {
      if (selected.length === 0) {
        selected.push({ ...message, content: message.content.slice(-Math.max(1, remaining)) });
      }
      break;
    }

    selected.push(message);
    characters += message.content.length;
  }

  return selected.reverse().map((message) => ({
    role: message.role === 'assistant' ? 'assistant' : 'user',
    content: message.content,
    sourceMessageId: message.id,
  }));
}
