import type { MemoryEntry, MemoryStatus, MemoryStore } from './types';

/**
 * Contract-first placeholder. The durable memory engine is a later prompt; this
 * store returns nothing and says so instead of fabricating recall.
 */
export function createUnconfiguredMemoryStore(): MemoryStore {
  return {
    describe: (): Promise<MemoryStatus> =>
      Promise.resolve({
        state: 'unconfigured',
        detail: 'Durable memory is not connected yet. The memory engine arrives in a later prompt.',
      }),
    recall: (): Promise<MemoryEntry[]> => Promise.resolve([]),
    remember: (): Promise<MemoryEntry | null> => Promise.resolve(null),
  };
}

export const memoryStore = createUnconfiguredMemoryStore();
