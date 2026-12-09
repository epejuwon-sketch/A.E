import type { AttachmentSummary } from '@/lib/modules/attachments/types';

export type MessageRole = 'user' | 'assistant' | 'system';

export type MessageStatus = 'pending' | 'complete' | 'failed' | 'cancelled' | 'interrupted';

export interface ConversationSummary {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  lastMessageAt: string | null;
  saved: boolean;
  messageCount: number;
  preview: string | null;
}

export interface ConversationMessage {
  id: string;
  conversationId: string;
  role: MessageRole;
  content: string;
  status: MessageStatus;
  provider: string | null;
  model: string | null;
  requestId: string | null;
  inputTokens?: number | null;
  outputTokens?: number | null;
  finishReason?: string | null;
  errorCode?: string | null;
  sequence: number;
  createdAt: string;
  attachments?: AttachmentSummary[];
}

export interface ConversationMessageSearchResult {
  messageId: string;
  conversationId: string;
  conversationTitle: string;
  role: MessageRole;
  content: string;
  status: MessageStatus;
  createdAt: string;
  score: number;
  verification: 'user_stated' | 'assistant_unverified' | 'system';
}

export interface ConversationDetail extends ConversationSummary {
  messages: ConversationMessage[];
}

export interface ConversationPage {
  items: ConversationSummary[];
  nextCursor: string | null;
}

export interface ListConversationsOptions {
  limit?: number;
  cursor?: string | null;
  savedOnly?: boolean;
}

export interface CreateConversationInput {
  title?: string;
}

export interface AppendMessageInput {
  role: MessageRole;
  content: string;
  status?: MessageStatus;
  provider?: string | null;
  model?: string | null;
  requestId?: string | null;
  inputTokens?: number | null;
  outputTokens?: number | null;
  finishReason?: string | null;
  errorCode?: string | null;
}

export interface UpdateMessageInput {
  content?: string;
  status?: MessageStatus;
  inputTokens?: number | null;
  outputTokens?: number | null;
  finishReason?: string | null;
  errorCode?: string | null;
}

export interface RepositoryStatus {
  state: 'ready' | 'unconfigured' | 'error';
  detail: string;
  driver: 'sqlite' | 'none';
}

/**
 * Durable conversation storage. Every method is scoped to an owner; there is no
 * unscoped read path, so ownership cannot be forgotten at a call site.
 */
export interface ConversationRepository {
  describe(): Promise<RepositoryStatus>;
  list(ownerId: string, options?: ListConversationsOptions): Promise<ConversationPage>;
  get(ownerId: string, conversationId: string): Promise<ConversationDetail | null>;
  create(ownerId: string, input?: CreateConversationInput): Promise<ConversationSummary>;
  appendMessage(
    ownerId: string,
    conversationId: string,
    input: AppendMessageInput,
  ): Promise<{ message: ConversationMessage; conversation: ConversationSummary } | null>;
  updateMessage(
    ownerId: string,
    conversationId: string,
    messageId: string,
    input: UpdateMessageInput,
  ): Promise<{ message: ConversationMessage; conversation: ConversationSummary } | null>;
  findMessageByRequestId(
    ownerId: string,
    conversationId: string,
    requestId: string,
  ): Promise<ConversationMessage | null>;
  reconcilePendingMessages(
    ownerId: string,
    conversationId: string,
    olderThan: string,
  ): Promise<number>;
  rename(
    ownerId: string,
    conversationId: string,
    title: string,
  ): Promise<ConversationSummary | null>;
  setSaved(
    ownerId: string,
    conversationId: string,
    saved: boolean,
  ): Promise<ConversationSummary | null>;
  remove(ownerId: string, conversationId: string): Promise<boolean>;
  searchMessages(
    ownerId: string,
    query: string,
    limit?: number,
  ): Promise<ConversationMessageSearchResult[]>;
}
