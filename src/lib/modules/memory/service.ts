import { createEnvelope, WATERFLOW_TOPICS } from '@/lib/modules/waterflow/events';
import { waterflow, type WaterflowBus } from '@/lib/modules/waterflow/bus';

import type {
  CreateMemoryInput,
  MemoryAuditRecord,
  MemoryConflict,
  MemoryQuery,
  MemoryRecord,
  MemoryRepository,
  MemoryRetrievalOptions,
  MemoryRetrievalResult,
  MemoryRevision,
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
  archive(ownerId: string, id: string, archived: boolean): Promise<MemoryRecord | null>;
  expireDue(ownerId: string, at?: string): Promise<number>;
  list(ownerId: string, query?: MemoryQuery): ReturnType<MemoryRepository['list']>;
  revisions(ownerId: string, id: string): Promise<MemoryRevision[]>;
  audit(ownerId: string, limit?: number): Promise<MemoryAuditRecord[]>;
  conflicts(ownerId: string, id: string): Promise<MemoryConflict[]>;
  recordProjectStatus(
    ownerId: string,
    input: ProjectStatusInput,
  ): Promise<{ memory: MemoryRecord; superseded: boolean }>;
  retrieve(
    ownerId: string,
    query: string,
    options?: MemoryRetrievalOptions,
  ): Promise<MemoryRetrievalResult>;
}

export interface ProjectStatusInput {
  project: string;
  status: string;
  repository?: string;
  branch?: string;
  milestone?: string;
  commit?: string;
  verified: boolean;
  source?: string;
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
        publish(
          bus,
          result.memory.approvalState === 'pending'
            ? WATERFLOW_TOPICS.memoryProposalCreated
            : WATERFLOW_TOPICS.memoryCreated,
          {
            memoryId: result.memory.id,
            category: result.memory.category,
            categoryDetail: result.memory.categoryDetail,
            sourceType: result.memory.sourceType,
          },
        );
      }
      return result;
    },

    async update(ownerId, id, input) {
      const memory = await repository.update(ownerId, id, input);
      if (memory) {
        if (input.approvalState === 'approved') {
          publish(bus, WATERFLOW_TOPICS.memoryProposalApproved, {
            memoryId: memory.id,
            category: memory.category,
          });
        } else if (input.approvalState === 'rejected') {
          publish(bus, WATERFLOW_TOPICS.memoryProposalRejected, {
            memoryId: memory.id,
            category: memory.category,
          });
        } else if (input.archived !== undefined) {
          publish(bus, WATERFLOW_TOPICS.memoryArchived, {
            memoryId: memory.id,
            archived: input.archived,
          });
        }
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

    async archive(ownerId, id, archived) {
      const memory = await repository.update(ownerId, id, {
        archived,
        reason: archived ? 'Owner archived memory' : 'Owner restored memory',
      });
      if (memory) {
        publish(bus, WATERFLOW_TOPICS.memoryArchived, { memoryId: memory.id, archived });
      }
      return memory;
    },

    async expireDue(ownerId, at) {
      const count = await repository.expireDue(ownerId, at);
      if (count > 0) publish(bus, WATERFLOW_TOPICS.memoryExpired, { count });
      return count;
    },

    async list(ownerId, query) {
      return repository.list(ownerId, query);
    },

    async revisions(ownerId, id) {
      return repository.revisions(ownerId, id);
    },

    async audit(ownerId, limit) {
      return repository.audit(ownerId, limit);
    },

    async conflicts(ownerId, id) {
      const conflicts = await repository.findConflicts(ownerId, id);
      if (conflicts.length > 0) {
        publish(bus, WATERFLOW_TOPICS.memoryConflictDetected, {
          memoryId: id,
          count: conflicts.length,
        });
      }
      return conflicts;
    },

    async recordProjectStatus(ownerId, input) {
      const project = input.project.trim();
      if (project.length === 0) throw new Error('A project name is required.');
      const existing = await repository.list(ownerId, {
        categories: ['project'],
        project,
        limit: 50,
        includePending: false,
      });
      const current = existing.items.find(
        (memory) =>
          !memory.supersededBy &&
          (memory.attributes.key === 'project_status' || memory.attributes.key === 'status'),
      );
      const attributes = {
        project,
        key: 'project_status',
        value: input.status,
        repository: input.repository ?? null,
        branch: input.branch ?? null,
        milestone: input.milestone ?? null,
        commit: input.commit ?? null,
        verified: input.verified,
        verifiedAt: input.verified ? new Date().toISOString() : null,
        source: input.source ?? 'Owner-provided project status',
      };
      const content = `${project} status${input.verified ? '' : ' (last reported, unverified)'}: ${input.status}${input.commit ? `; commit ${input.commit}` : ''}`;
      const base = {
        category: 'project' as const,
        categoryDetail: 'active_project' as const,
        title: `${project} status`,
        content,
        attributes,
        provenance: input.source ?? 'Owner-provided project status',
        confidence: input.verified ? 0.95 : 0.65,
        importance: 0.9,
        sourceReliability: input.verified ? 0.95 : 0.55,
        verificationState: input.verified ? ('explicit' as const) : ('unverified' as const),
        approvalState: 'approved' as const,
        retention: 'durable' as const,
      };
      if (current) {
        const result = await repository.supersede(ownerId, current.id, {
          ...base,
          reason: `Project status updated: ${input.status}`,
        });
        if (!result) throw new Error('Project status could not be updated.');
        publish(bus, WATERFLOW_TOPICS.memorySuperseded, {
          memoryId: result.previous.id,
          replacementId: result.replacement.id,
          category: 'project',
        });
        return { memory: result.replacement, superseded: true };
      }
      const created = await repository.create(ownerId, base);
      publish(bus, WATERFLOW_TOPICS.memoryCreated, {
        memoryId: created.memory.id,
        category: 'project',
        sourceType: created.memory.sourceType,
      });
      return { memory: created.memory, superseded: false };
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
