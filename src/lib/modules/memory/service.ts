import { createEnvelope, WATERFLOW_TOPICS } from '@/lib/modules/waterflow/events';
import { waterflow, type WaterflowBus } from '@/lib/modules/waterflow/bus';

import type {
  CreateMemoryInput,
  MemoryQuery,
  MemoryRecord,
  MemoryRepository,
  MemoryRetrievalOptions,
  MemoryRetrievalResult,
  SupersedeMemoryInput,
  UpdateMemoryInput,
} from './types';
import { getMemoryRepository } from './sqlite-repository';

export interface MemoryService {
  create(
    ownerId: string,
    input: CreateMemoryInput,
  ): Promise<{ memory: MemoryRecord; deduplicated: boolean }>;
  update(ownerId: string, id: string, input: UpdateMemoryInput): Promise<MemoryRecord | null>;
  supersede(
    ownerId: string,
    id: string,
    input: SupersedeMemoryInput,
  ): Promise<{ previous: MemoryRecord; replacement: MemoryRecord } | null>;
  remove(ownerId: string, id: string): Promise<boolean>;
  list(ownerId: string, query?: MemoryQuery): ReturnType<MemoryRepository['list']>;
  retrieve(
    ownerId: string,
    query: string,
    options?: MemoryRetrievalOptions,
  ): Promise<MemoryRetrievalResult>;
}

export interface MemoryServiceOptions {
  repository?: MemoryRepository;
  bus?: WaterflowBus;
}

function publish(
  bus: WaterflowBus,
  topic: (typeof WATERFLOW_TOPICS)[keyof typeof WATERFLOW_TOPICS],
  payload: Record<string, unknown>,
): void {
  void bus.publish(createEnvelope(topic, 'memory.service', payload));
}

let defaultService: MemoryService | null = null;

export function getMemoryService(): MemoryService {
  defaultService ??= createMemoryService();
  return defaultService;
}

export function createMemoryService(options: MemoryServiceOptions = {}): MemoryService {
  const repository = options.repository ?? getMemoryRepository();
  const bus = options.bus ?? waterflow;

  return {
    async create(ownerId, input) {
      const result = await repository.create(ownerId, input);
      if (!result.deduplicated) {
        publish(bus, WATERFLOW_TOPICS.memoryCreated, {
          memoryId: result.memory.id,
          category: result.memory.category,
          sourceType: result.memory.sourceType,
        });
      }
      return result;
    },

    async update(ownerId, id, input) {
      const memory = await repository.update(ownerId, id, input);
      if (memory) {
        publish(bus, WATERFLOW_TOPICS.memoryUpdated, {
          memoryId: memory.id,
          category: memory.category,
          corrected: input.content !== undefined,
        });
      }
      return memory;
    },

    async supersede(ownerId, id, input) {
      const result = await repository.supersede(ownerId, id, input);
      if (result) {
        publish(bus, WATERFLOW_TOPICS.memorySuperseded, {
          memoryId: result.previous.id,
          replacementId: result.replacement.id,
          category: result.replacement.category,
        });
      }
      return result;
    },

    async remove(ownerId, id) {
      const removed = await repository.remove(ownerId, id);
      if (removed) publish(bus, WATERFLOW_TOPICS.memoryDeleted, { memoryId: id });
      return removed;
    },

    async list(ownerId, query) {
      return repository.list(ownerId, query);
    },

    async retrieve(ownerId, query, options) {
      publish(bus, WATERFLOW_TOPICS.memoryRetrievalStarted, {
        ownerId,
        queryLength: query.length,
      });
      try {
        const result = await repository.retrieve(ownerId, query, options);
        publish(bus, WATERFLOW_TOPICS.memoryRetrievalCompleted, {
          ownerId,
          selected: result.records.length,
          conflicts: result.conflicts.length,
        });
        return result;
      } catch (error) {
        publish(bus, WATERFLOW_TOPICS.memoryRetrievalFailed, {
          ownerId,
          code: 'retrieval_failed',
        });
        throw error;
      }
    },
  };
}
