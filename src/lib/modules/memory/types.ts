export type MemoryKind = 'episode' | 'fact' | 'preference';

export interface MemoryEntry {
  id: string;
  kind: MemoryKind;
  content: string;
  createdAt: string;
  source: string;
}

export interface MemoryStatus {
  state: 'unconfigured' | 'ready' | 'error';
  detail: string;
}

export interface MemoryStore {
  describe(): Promise<MemoryStatus>;
  recall(query: string, limit?: number): Promise<MemoryEntry[]>;
  remember(entry: Omit<MemoryEntry, 'id' | 'createdAt'>): Promise<MemoryEntry | null>;
}
