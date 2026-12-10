import { logger } from '@/lib/platform/logger';
import { getServerEnv } from '@/lib/platform/env';
import { getConversationRepository, type ConversationRepository } from '@/lib/modules/conversation';
import { getDocumentRepository, type DocumentRepository } from '@/lib/modules/documents';
import { getMemoryRepository, type MemoryRepository } from '@/lib/modules/memory';
import { getResearchRepository, type ResearchRepository } from '@/lib/modules/research';
import { createEnvelope, WATERFLOW_TOPICS } from '@/lib/modules/waterflow/events';
import { waterflow, type WaterflowBus } from '@/lib/modules/waterflow/bus';

import type {
  KnowledgeConflict,
  KnowledgeSearchOptions,
  KnowledgeSearchResult,
  KnowledgeSourceKind,
} from '../types';
import { detectConflicts } from './conflicts';
import { assembleContext, explainRetrieval } from './context';
import { syncEntitiesFromCandidates, entityHints } from './entities';
import { getKnowledgeEmbeddingProvider, type GeminiEmbeddingOptions } from './embeddings';
import { understandQuery, type QueryEntityHint } from './query';
import { rankCandidates } from './ranking';
import { inferRelationships } from './relationships';
import {
  getKnowledgeIntelligenceRepository,
  type KnowledgeIntelligenceRepository,
} from './repository';
import {
  indexKnowledgeEmbeddings,
  knowledgeEmbeddingStatus,
  semanticScoresFor,
  type IndexEmbeddingsResult,
} from './semantic';
import { collectCandidates } from './sources';
import type {
  CreateKnowledgeRelationshipInput,
  KnowledgeConflictRecord,
  KnowledgeContextBundle,
  KnowledgeEmbeddingStatus,
  KnowledgeEntityRecord,
  KnowledgeFreshness,
  KnowledgeRecordRef,
  KnowledgeRelationshipRecord,
  KnowledgeRetrievalExplanation,
  KnowledgeTemporalState,
} from './types';

export interface KnowledgeIntelligenceServiceOptions {
  memory?: MemoryRepository;
  documents?: DocumentRepository;
  conversations?: ConversationRepository;
  research?: ResearchRepository;
  repository?: KnowledgeIntelligenceRepository;
  embeddingProvider?: ReturnType<typeof getKnowledgeEmbeddingProvider>;
  bus?: WaterflowBus;
  now?: () => Date;
  staleDays?: number;
  embeddingOptions?: GeminiEmbeddingOptions;
}

export interface KnowledgeSearchExtended extends KnowledgeSearchResult {
  context: KnowledgeContextBundle;
  retrieval: KnowledgeRetrievalExplanation;
}

export interface KnowledgeIntelligenceService {
  search(
    ownerId: string,
    query: string,
    options?: KnowledgeSearchOptions,
  ): Promise<KnowledgeSearchExtended>;
  context(
    ownerId: string,
    query: string,
    options?: {
      maxRecords?: number;
      maxChars?: number;
      maxPerCategory?: number;
      includeHistorical?: boolean;
      conversationId?: string;
    },
  ): Promise<KnowledgeContextBundle>;
  explain(
    ownerId: string,
    query: string,
    options?: KnowledgeSearchOptions,
  ): Promise<KnowledgeRetrievalExplanation>;
  embeddingStatus(ownerId: string): Promise<KnowledgeEmbeddingStatus>;
  verifyEmbeddings(ownerId: string): Promise<KnowledgeEmbeddingStatus>;
  indexEmbeddings(ownerId: string, maxChunks?: number): Promise<IndexEmbeddingsResult>;
  relationships(
    ownerId: string,
    options?: {
      source?: KnowledgeRecordRef;
      target?: KnowledgeRecordRef;
      relationshipType?: KnowledgeRelationshipRecord['relationshipType'];
      limit?: number;
    },
  ): Promise<KnowledgeRelationshipRecord[]>;
  createRelationship(
    ownerId: string,
    input: CreateKnowledgeRelationshipInput,
  ): Promise<KnowledgeRelationshipRecord>;
  entities(ownerId: string, query?: string, limit?: number): Promise<KnowledgeEntityRecord[]>;
  entity(ownerId: string, entityId: string): Promise<KnowledgeEntityRecord | null>;
  addAlias(ownerId: string, entityId: string, alias: string): Promise<boolean>;
  conflicts(
    ownerId: string,
    options?: { status?: KnowledgeConflictRecord['status']; limit?: number },
  ): Promise<KnowledgeConflictRecord[]>;
  updateConflict(
    ownerId: string,
    conflictId: string,
    status: KnowledgeConflictRecord['status'],
  ): Promise<KnowledgeConflictRecord | null>;
  freshness(
    ownerId: string,
    source: KnowledgeSourceKind,
    id: string,
  ): Promise<{ temporal: KnowledgeTemporalState; freshness: KnowledgeFreshness } | null>;
}

const ALL_SOURCES: KnowledgeSourceKind[] = [
  'memory',
  'project',
  'document',
  'drive',
  'conversation',
  'research',
  'research_evidence',
];

function sourceLabel(kind: KnowledgeSourceKind): string {
  if (kind === 'research') return 'Research reports';
  if (kind === 'research_evidence') return 'Research evidence';
  if (kind === 'project') return 'Project memory';
  if (kind === 'drive') return 'Google Drive';
  if (kind === 'conversation') return 'Conversation history';
  if (kind === 'document') return 'Indexed documents';
  return 'Approved memory';
}

export function createKnowledgeIntelligenceService(
  options: KnowledgeIntelligenceServiceOptions = {},
): KnowledgeIntelligenceService {
  const repository = options.repository ?? getKnowledgeIntelligenceRepository();
  const provider = options.embeddingProvider ?? getKnowledgeEmbeddingProvider();
  const bus = options.bus ?? waterflow;
  const now = options.now ?? (() => new Date());
  const env = getServerEnv();
  const staleDays = options.staleDays ?? env.A_E_KNOWLEDGE_STALE_DAYS;
  const sourceRepositories = {
    memory: options.memory ?? getMemoryRepository(),
    documents: options.documents ?? getDocumentRepository(),
    conversations: options.conversations ?? getConversationRepository(),
    research: options.research ?? getResearchRepository(),
  };

  function publish(
    topic: (typeof WATERFLOW_TOPICS)[keyof typeof WATERFLOW_TOPICS],
    payload: Record<string, unknown>,
  ): void {
    void bus.publish(createEnvelope(topic, 'knowledge.intelligence', payload));
  }

  async function hintsFor(ownerId: string): Promise<{
    projects: QueryEntityHint[];
    entities: QueryEntityHint[];
  }> {
    const [memories, entities] = await Promise.all([
      sourceRepositories.memory.list(ownerId, { categories: ['project'], limit: 100 }),
      repository.listEntities(ownerId, undefined, 100),
    ]);
    const projects = new Map<string, QueryEntityHint>();
    for (const memory of memories.items) {
      const project =
        typeof memory.attributes.project === 'string' ? memory.attributes.project : null;
      if (project) projects.set(project.toLowerCase(), { name: project });
    }
    for (const entity of entities) {
      if (entity.entityType === 'project') {
        projects.set(entity.canonicalName.toLowerCase(), entityHints([entity])[0]!);
      }
    }
    return { projects: [...projects.values()], entities: entityHints(entities) };
  }

  async function run(
    ownerId: string,
    query: string,
    options: KnowledgeSearchOptions & {
      maxChars?: number;
      maxPerCategory?: number;
      includeHistorical?: boolean;
    } = {},
  ) {
    const text = query.trim();
    const sources = new Set<KnowledgeSourceKind>(options.sources ?? ALL_SOURCES);
    publish(WATERFLOW_TOPICS.knowledgeQueryReceived, {
      ownerId,
      queryLength: text.length,
      sources: [...sources],
    });
    publish(WATERFLOW_TOPICS.knowledgeRetrievalStarted, {
      ownerId,
      queryLength: text.length,
    });
    try {
      const hints = await hintsFor(ownerId);
      const understanding = understandQuery(text, hints);
      const loaded = await collectCandidates({
        ownerId,
        sources,
        understanding,
        repositories: sourceRepositories,
        excludeConversationId: options.excludeConversationId,
        maxDocuments: env.A_E_KNOWLEDGE_MAX_CHUNKS,
      });
      const projectFilter = options.project?.trim().toLowerCase();
      const candidates = loaded.filter(
        (candidate) =>
          (!projectFilter || (candidate.project ?? '').toLowerCase().includes(projectFilter)) &&
          (!options.category || candidate.category === options.category),
      );
      const semantic = await semanticScoresFor({
        ownerId,
        query: understanding.semanticQuery || text,
        candidates,
        provider,
        repository,
      });
      const detected = detectConflicts(candidates);
      const persistedConflicts: KnowledgeConflictRecord[] = [];
      for (const conflict of detected.slice(0, 20)) {
        try {
          persistedConflicts.push(
            await repository.upsertConflict(ownerId, {
              left: { kind: conflict.left.source, id: conflict.left.id },
              right: { kind: conflict.right.source, id: conflict.right.id },
              conflictType: conflict.conflictType,
              subject: conflict.subject,
              reason: conflict.reason,
              status: conflict.status,
              provenance: 'Deterministic knowledge comparison',
              evidence: [conflict.left.excerpt.slice(0, 300), conflict.right.excerpt.slice(0, 300)],
            }),
          );
        } catch (error) {
          logger.warn('knowledge.conflict_persist_failed', { error });
        }
      }
      if (persistedConflicts.some((conflict) => conflict.status === 'open')) {
        publish(WATERFLOW_TOPICS.knowledgeConflictDetected, {
          ownerId,
          conflicts: persistedConflicts.filter((conflict) => conflict.status === 'open').length,
        });
      }
      const hits = rankCandidates(candidates, understanding, {
        now: now(),
        staleDays,
        semanticScores: semantic.scores,
      });
      const includeHistorical =
        options.includeHistorical ??
        (understanding.intents.includes('recall_decision') ||
          /\b(previous|earlier|historical|old|superseded|before|changed since)\b/.test(
            understanding.normalized,
          ));
      const context = assembleContext({
        understanding,
        hits,
        conflicts: persistedConflicts,
        semantic: {
          operational: semantic.operational,
          detail: semantic.detail,
          model: semantic.model,
        },
        options: {
          maxRecords: Math.min(30, Math.max(1, options.limit ?? env.A_E_KNOWLEDGE_CONTEXT_RECORDS)),
          maxChars: Math.min(
            env.A_E_KNOWLEDGE_CONTEXT_CHARS,
            Math.max(500, options.maxChars ?? env.A_E_KNOWLEDGE_CONTEXT_CHARS),
          ),
          maxPerCategory: Math.min(
            env.A_E_KNOWLEDGE_CONTEXT_PER_CATEGORY,
            Math.max(1, options.maxPerCategory ?? env.A_E_KNOWLEDGE_CONTEXT_PER_CATEGORY),
          ),
          includeHistorical,
        },
      });
      const auditId = await repository.recordAudit({
        ownerId,
        query: text,
        strategy: context.strategies.join(' + '),
        sourceCounts: hits.reduce<Record<string, number>>((counts, hit) => {
          counts[hit.source] = (counts[hit.source] ?? 0) + 1;
          return counts;
        }, {}),
        resultCount: context.items.length,
        contextChars: context.budget.usedChars,
        conflictCount: context.conflicts.length,
        missing: context.missing.map((entry) => entry.category),
      });
      context.auditId = auditId;
      try {
        const topCandidates = candidates
          .filter((candidate) =>
            hits.some((hit) => hit.id === candidate.id || hit.id.startsWith(`${candidate.id}:`)),
          )
          .slice(0, 40);
        await syncEntitiesFromCandidates(ownerId, topCandidates, repository);
        await inferRelationships({
          ownerId,
          candidates: topCandidates,
          conflicts: detected.slice(0, 20),
          repository,
        });
      } catch (error) {
        logger.warn('knowledge.graph_sync_failed', { error });
      }
      const oldConflicts: KnowledgeConflict[] = persistedConflicts.map((conflict) => {
        const left = candidates.find(
          (candidate) =>
            candidate.source === conflict.left.kind && candidate.id === conflict.left.id,
        );
        const right = candidates.find(
          (candidate) =>
            candidate.source === conflict.right.kind && candidate.id === conflict.right.id,
        );
        return {
          reason: conflict.reason,
          left: {
            id: conflict.left.id,
            source: conflict.left.kind,
            title: left?.title ?? conflict.left.id,
            content: left?.excerpt ?? '',
            updatedAt: left?.updatedAt ?? conflict.updatedAt,
          },
          right: {
            id: conflict.right.id,
            source: conflict.right.kind,
            title: right?.title ?? conflict.right.id,
            content: right?.excerpt ?? '',
            updatedAt: right?.updatedAt ?? conflict.updatedAt,
          },
        };
      });
      const counts = hits.reduce<Record<string, number>>((accumulator, hit) => {
        accumulator[hit.source] = (accumulator[hit.source] ?? 0) + 1;
        return accumulator;
      }, {});
      const sourcesSummary = ALL_SOURCES.map((kind) => ({
        kind,
        label: sourceLabel(kind),
        count: counts[kind] ?? 0,
        state: 'ready' as const,
        detail:
          kind === 'research' || kind === 'research_evidence'
            ? 'Owner-scoped research records'
            : 'Owner-scoped records available to retrieval',
        lastUpdatedAt:
          hits
            .filter((hit) => hit.source === kind)
            .map((hit) => hit.updatedAt)
            .sort((left, right) => Date.parse(right) - Date.parse(left))[0] ?? null,
      }));
      publish(WATERFLOW_TOPICS.knowledgeRetrievalCompleted, {
        ownerId,
        queryLength: text.length,
        candidates: candidates.length,
        selected: context.items.length,
        conflicts: persistedConflicts.length,
        semantic: semantic.operational,
      });
      publish(WATERFLOW_TOPICS.knowledgeContextAssembled, {
        ownerId,
        records: context.items.length,
        chars: context.budget.usedChars,
        missing: context.missing.length,
        auditId,
      });
      if (context.missing.length > 0) {
        publish(WATERFLOW_TOPICS.knowledgeContextInsufficient, {
          ownerId,
          missing: context.missing.map((entry) => entry.category),
        });
      }
      return {
        understanding,
        candidates,
        hits,
        context,
        conflicts: oldConflicts,
        semantic,
        sourcesSummary,
        excludedCount: Math.max(0, hits.length - context.items.length),
      };
    } catch (error) {
      publish(WATERFLOW_TOPICS.knowledgeRetrievalFailed, {
        ownerId,
        queryLength: text.length,
        code: 'retrieval_failed',
      });
      throw error;
    }
  }

  async function filterExisting(
    ownerId: string,
    refs: readonly KnowledgeRecordRef[],
  ): Promise<KnowledgeRecordRef[]> {
    const checks = await Promise.all(
      refs.map(async (ref) => ({ ref, exists: await repository.recordExists(ownerId, ref) })),
    );
    return checks.filter((entry) => entry.exists).map((entry) => entry.ref);
  }

  return {
    async search(ownerId, query, searchOptions = {}) {
      const result = await run(ownerId, query, searchOptions);
      const limit = Math.min(30, Math.max(1, searchOptions.limit ?? 12));
      return {
        query: query.trim(),
        hits: result.hits.slice(0, limit),
        conflicts: result.conflicts,
        sources: result.sourcesSummary,
        embeddings: {
          operational: result.semantic.operational,
          detail: result.semantic.detail,
        },
        total: result.hits.length,
        context: result.context,
        retrieval: explainRetrieval(result.context, result.excludedCount),
      };
    },

    async context(ownerId, query, contextOptions = {}) {
      const result = await run(ownerId, query, {
        limit: contextOptions.maxRecords,
        maxChars: contextOptions.maxChars,
        maxPerCategory: contextOptions.maxPerCategory,
        includeHistorical: contextOptions.includeHistorical,
        excludeConversationId: contextOptions.conversationId,
      });
      return result.context;
    },

    async explain(ownerId, query, searchOptions = {}) {
      const result = await run(ownerId, query, searchOptions);
      return explainRetrieval(result.context, result.excludedCount);
    },

    async embeddingStatus(ownerId) {
      return knowledgeEmbeddingStatus({ ownerId, provider, repository });
    },

    async verifyEmbeddings(ownerId) {
      await provider.verify();
      return knowledgeEmbeddingStatus({ ownerId, provider, repository });
    },

    async indexEmbeddings(ownerId, maxChunks) {
      const result = await indexKnowledgeEmbeddings({
        ownerId,
        provider,
        repository,
        documents: sourceRepositories.documents,
        memory: sourceRepositories.memory,
        research: sourceRepositories.research,
        maxChunks,
      });
      if (result.indexed > 0) {
        publish(WATERFLOW_TOPICS.knowledgeEmbeddingCreated, {
          ownerId,
          indexed: result.indexed,
          failed: result.failed,
        });
      }
      if (result.failed > 0) {
        publish(WATERFLOW_TOPICS.knowledgeEmbeddingFailed, {
          ownerId,
          failed: result.failed,
        });
      }
      return result;
    },

    async relationships(ownerId, relationshipOptions = {}) {
      const relationships = await repository.listRelationships(ownerId, relationshipOptions);
      const checks = await Promise.all(
        relationships.map(async (relationship) => ({
          relationship,
          valid:
            (await repository.recordExists(ownerId, relationship.source)) &&
            (await repository.recordExists(ownerId, relationship.target)),
        })),
      );
      return checks.filter((entry) => entry.valid).map((entry) => entry.relationship);
    },

    async createRelationship(ownerId, input) {
      if (input.source.kind === input.target.kind && input.source.id === input.target.id) {
        throw new Error('A relationship requires two different records.');
      }
      if (!input.provenance.trim()) throw new Error('Relationship provenance is required.');
      const [sourceExists, targetExists] = await Promise.all([
        repository.recordExists(ownerId, input.source),
        repository.recordExists(ownerId, input.target),
      ]);
      if (!sourceExists || !targetExists) {
        throw new Error('Both relationship records must exist for this owner.');
      }
      return repository.createRelationship(ownerId, {
        source: input.source,
        target: input.target,
        relationshipType: input.relationshipType,
        provenance: input.provenance.trim(),
        verificationState: input.verificationState ?? 'inferred',
        evidence: input.evidence ?? [],
      });
    },

    async entities(ownerId, query, limit) {
      const entities = await repository.listEntities(ownerId, query, limit);
      return Promise.all(
        entities.map(async (entity) => ({
          ...entity,
          linkedRecords: await filterExisting(ownerId, entity.linkedRecords),
        })),
      );
    },

    async entity(ownerId, entityId) {
      const entity = await repository.getEntity(ownerId, entityId);
      if (!entity) return null;
      return { ...entity, linkedRecords: await filterExisting(ownerId, entity.linkedRecords) };
    },

    async addAlias(ownerId, entityId, alias) {
      return repository.addAlias(ownerId, entityId, alias, 'Owner-confirmed entity alias');
    },

    async conflicts(ownerId, conflictOptions = {}) {
      return repository.listConflicts(ownerId, conflictOptions);
    },

    async updateConflict(ownerId, conflictId, status) {
      return repository.updateConflictStatus(ownerId, conflictId, status);
    },

    async freshness(ownerId, source, id) {
      const hints = await hintsFor(ownerId);
      const understanding = understandQuery('', hints);
      const candidates = await collectCandidates({
        ownerId,
        sources: new Set<KnowledgeSourceKind>([source]),
        understanding,
        repositories: sourceRepositories,
      });
      const candidate = candidates.find((entry) => entry.id === id || entry.chunkId === id);
      if (!candidate) return null;
      const hits = rankCandidates(candidates, understanding, { now: now(), staleDays });
      const hit = hits.find((entry) => entry.id === id || entry.id.startsWith(`${id}:`));
      if (!hit) {
        return {
          temporal: 'unknown',
          freshness: {
            state: 'unknown',
            ageDays: null,
            lastUpdatedAt: candidate.updatedAt,
            lastVerifiedAt: candidate.verifiedAt,
            lastIndexedAt: candidate.indexedAt,
            publishedAt: candidate.publishedAt,
            expiresAt: candidate.expiresAt,
            reasons: ['The record was found but did not match a query signal.'],
          },
        };
      }
      return { temporal: hit.temporal, freshness: hit.freshness };
    },
  };
}

let service: KnowledgeIntelligenceService | null = null;

export function getKnowledgeIntelligenceService(
  options: KnowledgeIntelligenceServiceOptions = {},
): KnowledgeIntelligenceService {
  service ??= createKnowledgeIntelligenceService(options);
  return service;
}

export function resetKnowledgeIntelligenceServiceForTests(): void {
  service = null;
}
