import { createEnvelope, WATERFLOW_TOPICS } from '@/lib/modules/waterflow/events';
import { waterflow, type WaterflowBus } from '@/lib/modules/waterflow/bus';
import { getConversationRepository, type ConversationRepository } from '@/lib/modules/conversation';
import { getDocumentRepository, type DocumentRepository } from '@/lib/modules/documents';
import { getDriveService, type DriveService } from '@/lib/modules/google-drive';
import {
  getMemoryRepository,
  type MemoryDetailCategory,
  type MemoryRecord,
  type MemoryRepository,
} from '@/lib/modules/memory';

import type {
  KnowledgeConflict,
  KnowledgeHit,
  KnowledgeSearchOptions,
  KnowledgeSearchResult,
  KnowledgeSourceKind,
  KnowledgeSourceSummary,
  KnowledgeStatus,
} from './types';

const MAX_HITS = 30;

function excerpt(value: string, limit = 500): string {
  const clean = value.replace(/\s+/g, ' ').trim();
  return clean.length > limit ? `${clean.slice(0, limit - 1)}…` : clean;
}

function memoryHit(record: MemoryRecord): KnowledgeHit {
  const project =
    typeof record.attributes.project === 'string' ? record.attributes.project : undefined;
  const source: KnowledgeSourceKind =
    record.category === 'project' || project ? 'project' : 'memory';
  return {
    id: record.id,
    source,
    title: record.title,
    excerpt: excerpt(record.content),
    score: record.importance + record.confidence,
    verification:
      record.verificationState === 'unverified'
        ? 'assistant_unverified'
        : record.approvalState === 'approved'
          ? 'owner_approved'
          : 'owner_stated',
    provenance: record.provenance,
    updatedAt: record.updatedAt,
    project,
    category: record.categoryDetail ?? record.category,
    sourceRef: {
      kind: source,
      id: record.id,
      conversationId: record.sourceConversationId ?? undefined,
      messageId: record.sourceMessageId ?? undefined,
      url: record.sourceConversationId ? `/chat/${record.sourceConversationId}` : undefined,
    },
  };
}

function sourceSummary(
  kind: KnowledgeSourceKind,
  label: string,
  count: number,
  detail: string,
  state: KnowledgeSourceSummary['state'] = 'ready',
): KnowledgeSourceSummary {
  return { kind, label, count, state, detail };
}

export interface KnowledgeServiceOptions {
  memory?: MemoryRepository;
  documents?: DocumentRepository;
  conversations?: ConversationRepository;
  drive?: DriveService;
  bus?: WaterflowBus;
}

export interface KnowledgeService {
  search(
    ownerId: string,
    query: string,
    options?: KnowledgeSearchOptions,
  ): Promise<KnowledgeSearchResult>;
  status(ownerId: string): Promise<KnowledgeStatus>;
}

export function createKnowledgeService(options: KnowledgeServiceOptions = {}): KnowledgeService {
  const memory = options.memory ?? getMemoryRepository();
  const documents = options.documents ?? getDocumentRepository();
  const conversations = options.conversations ?? getConversationRepository();
  const drive = options.drive ?? getDriveService();
  const bus = options.bus ?? waterflow;

  async function sourceSummaries(ownerId: string): Promise<KnowledgeSourceSummary[]> {
    const [memoryList, projectList, documentList, conversationPage, driveStatus] =
      await Promise.all([
        memory.list(ownerId, { limit: 1 }),
        memory.list(ownerId, { categories: ['project'], limit: 100 }),
        documents.list(ownerId, 200),
        conversations.list(ownerId, { limit: 100 }),
        drive.status(ownerId),
      ]);
    return [
      sourceSummary(
        'memory',
        'Approved memory',
        memoryList.total,
        'Owner-approved personal memory',
      ),
      sourceSummary(
        'project',
        'Project memory',
        projectList.total,
        'Project status, decisions and constraints',
      ),
      sourceSummary(
        'document',
        'Indexed documents',
        documentList.total,
        'Owner-uploaded text documents',
      ),
      sourceSummary(
        'drive',
        'Google Drive',
        driveStatus.indexedDocuments,
        driveStatus.detail,
        driveStatus.connected ? (driveStatus.verified ? 'connected' : 'ready') : 'blocked',
      ),
      sourceSummary(
        'conversation',
        'Conversation history',
        conversationPage.items.length,
        'Previous owner and assistant messages',
      ),
    ];
  }

  async function search(
    ownerId: string,
    query: string,
    searchOptions: KnowledgeSearchOptions = {},
  ): Promise<KnowledgeSearchResult> {
    const text = query.trim();
    const limit = Math.min(MAX_HITS, Math.max(1, searchOptions.limit ?? 12));
    const sources = new Set<KnowledgeSourceKind>(
      searchOptions.sources ?? ['memory', 'project', 'document', 'drive', 'conversation'],
    );
    const hits: KnowledgeHit[] = [];
    const conflicts: KnowledgeConflict[] = [];
    const memoryRecords: MemoryRecord[] = [];

    if (text.length > 0 && (sources.has('memory') || sources.has('project'))) {
      const result = await memory.list(ownerId, {
        query: text,
        project: searchOptions.project,
        categoryDetail: searchOptions.category as MemoryDetailCategory | undefined,
        limit: 30,
        includePending: false,
      });
      for (const record of result.items) {
        memoryRecords.push(record);
        const hit = memoryHit(record);
        if (sources.has(hit.source)) hits.push(hit);
      }
      const seen = new Set<string>();
      for (const record of memoryRecords.slice(0, 10)) {
        for (const conflict of await memory.findConflicts(ownerId, record.id)) {
          const key = [conflict.left.id, conflict.right.id].sort().join(':');
          if (seen.has(key)) continue;
          seen.add(key);
          conflicts.push({
            reason: conflict.reason,
            left: {
              id: conflict.left.id,
              source: 'memory',
              title: conflict.left.title,
              content: conflict.left.content,
              updatedAt: conflict.left.updatedAt,
            },
            right: {
              id: conflict.right.id,
              source: 'memory',
              title: conflict.right.title,
              content: conflict.right.content,
              updatedAt: conflict.right.updatedAt,
            },
          });
        }
      }
    }

    if (text.length > 0 && sources.has('document')) {
      const documentHits = await documents.search(ownerId, text, limit);
      for (const hit of documentHits) {
        const source: KnowledgeSourceKind =
          hit.document.sourceType === 'drive' ? 'drive' : 'document';
        if (!sources.has(source)) continue;
        hits.push({
          id: `${hit.document.id}:${hit.chunk.id}`,
          source,
          title: hit.document.name,
          excerpt: excerpt(hit.chunk.content),
          score: hit.score,
          verification: 'document',
          provenance: hit.document.provenance,
          updatedAt: hit.document.updatedAt,
          project:
            typeof hit.document.metadata.project === 'string'
              ? hit.document.metadata.project
              : undefined,
          category: hit.document.sourceType,
          sourceRef: {
            kind: source,
            id: hit.document.id,
            documentId: hit.document.id,
            url: `/api/knowledge/sources/${hit.document.id}`,
          },
        });
      }
    }

    if (text.length > 0 && sources.has('conversation')) {
      const conversationHits = await conversations.searchMessages(ownerId, text, limit);
      for (const hit of conversationHits) {
        if (hit.conversationId === searchOptions.excludeConversationId) continue;
        hits.push({
          id: `${hit.conversationId}:${hit.messageId}`,
          source: 'conversation',
          title: hit.conversationTitle,
          excerpt: excerpt(hit.content),
          score: hit.score,
          verification:
            hit.verification === 'user_stated'
              ? 'owner_stated'
              : hit.verification === 'assistant_unverified'
                ? 'assistant_unverified'
                : 'verified',
          provenance: `Conversation ${hit.conversationId}`,
          updatedAt: hit.createdAt,
          sourceRef: {
            kind: 'conversation',
            id: hit.conversationId,
            conversationId: hit.conversationId,
            messageId: hit.messageId,
            url: `/chat/${hit.conversationId}`,
          },
        });
      }
    }

    const ranked = hits
      .sort(
        (left, right) =>
          right.score - left.score || Date.parse(right.updatedAt) - Date.parse(left.updatedAt),
      )
      .slice(0, limit);
    const summaries = await sourceSummaries(ownerId);
    void bus.publish(
      createEnvelope(WATERFLOW_TOPICS.knowledgeSearchCompleted, 'knowledge.service', {
        queryLength: text.length,
        hits: ranked.length,
        conflicts: conflicts.length,
        sources: [...new Set(ranked.map((hit) => hit.source))],
      }),
    );
    return {
      query: text,
      hits: ranked,
      conflicts,
      sources: summaries,
      embeddings: {
        operational: false,
        detail:
          'No embedding model or vector store is configured. A E uses bounded lexical relevance only.',
      },
      total: ranked.length,
    };
  }

  return {
    search,
    async status(ownerId) {
      const driveStatus = await drive.status(ownerId);
      return {
        sources: await sourceSummaries(ownerId),
        drive: driveStatus,
        embeddings: {
          operational: false,
          detail:
            'No embedding model or vector store is configured. A E uses bounded lexical relevance only.',
        },
      };
    },
  };
}

let service: KnowledgeService | null = null;

export function getKnowledgeService(): KnowledgeService {
  service ??= createKnowledgeService();
  return service;
}

export function resetKnowledgeServiceForTests(): void {
  service = null;
}
