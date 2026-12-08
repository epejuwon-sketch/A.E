export interface ConversationSummary {
  id: string;
  title: string;
  updatedAt: string;
  messageCount: number;
}

export interface RepositoryStatus {
  state: 'unconfigured' | 'ready' | 'error';
  detail: string;
}

export interface ConversationRepository {
  describe(): Promise<RepositoryStatus>;
  list(limit?: number): Promise<ConversationSummary[]>;
  get(id: string): Promise<ConversationSummary | null>;
}
