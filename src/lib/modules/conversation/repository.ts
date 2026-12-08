import type { ConversationRepository, ConversationSummary, RepositoryStatus } from './types';

const STATUS: RepositoryStatus = {
  state: 'unconfigured',
  detail:
    'Durable conversation storage is not connected yet. Chat history arrives in a later prompt.',
};

/**
 * Honest empty implementation for the foundation prompt. It reports that
 * persistence is unconfigured rather than pretending history exists.
 */
export function createUnconfiguredConversationRepository(): ConversationRepository {
  return {
    describe: (): Promise<RepositoryStatus> => Promise.resolve(STATUS),
    list: (): Promise<ConversationSummary[]> => Promise.resolve([]),
    get: (): Promise<ConversationSummary | null> => Promise.resolve(null),
  };
}

export const conversationRepository = createUnconfiguredConversationRepository();
