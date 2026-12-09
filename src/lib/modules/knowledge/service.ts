import { createEnvelope, WATERFLOW_TOPICS } from '@/lib/modules/waterflow/events';
import { waterflow, type WaterflowBus } from '@/lib/modules/waterflow/bus';
import { getConversationRepository, type ConversationRepository } from '@/lib/modules/conversation';
import { getDocumentRepository, type DocumentRepository } from '@/lib/modules/documents';
import { getDriveService, type DriveService } from '@/lib/modules/google-drive';
import { getMemoryRepository, type MemoryRepository } from '@/lib/modules/memory';
import { getResearchRepository, type ResearchRepository } from '@/lib/modules/research';

import {
  createKnowledgeIntelligenceService,
  type KnowledgeIntelligenceService,
} from './intelligence';
import type {
  KnowledgeSearchOptions,
  KnowledgeSearchResult,
  KnowledgeSourceKind,
  KnowledgeSourceSummary,
  KnowledgeStatus,
} from './types';

function sourceSummary(
  kind: KnowledgeSourceKind,
  label: string,
  count: number,
  detail: string,
  state: KnowledgeSourceSummary['state'] = 'ready',
): KnowledgeSourceSummary {
  return { kind, label, count, detail, state };
}

export interface KnowledgeServiceOptions {
  memory?: MemoryRepository;
  documents?: DocumentRepository;
  conversations?: ConversationRepository;
  research?: ResearchRepository;
  drive?: DriveService;
  bus?: WaterflowBus;
  intelligence?: KnowledgeIntelligenceService;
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
  const research = options.research ?? getResearchRepository();
  const drive = options.drive ?? getDriveService();
  const bus = options.bus ?? waterflow;
  const intelligence =
    options.intelligence ??
    createKnowledgeIntelligenceService({ memory, documents, conversations, research, bus });

  async function sourceSummaries(ownerId: string): Promise<KnowledgeSourceSummary[]> {
    const [memoryList, projectList, documentList, conversationPage, driveStatus, researchList] =
      await Promise.all([
        memory.list(ownerId, { limit: 1 }),
        memory.list(ownerId, { categories: ['project'], limit: 100 }),
        documents.list(ownerId, 200),
        conversations.list(ownerId, { limit: 100 }),
        drive.status(ownerId),
        research.listProjects(ownerId, { limit: 100 }),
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
        documentList.items.filter((document) => document.sourceType !== 'drive').length,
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
      sourceSummary(
        'research',
        'Research reports',
        researchList.items.filter((project) => project.reportVersion > 0).length,
        'Cited reports from owner-scoped investigations',
      ),
      sourceSummary(
        'research_evidence',
        'Research evidence',
        researchList.total,
        'Evidence records are available through their research reports',
      ),
    ];
  }

  return {
    async search(ownerId, query, searchOptions = {}) {
      const result = await intelligence.search(ownerId, query, searchOptions);
      const summaries = await sourceSummaries(ownerId);
      void bus.publish(
        createEnvelope(WATERFLOW_TOPICS.knowledgeSearchCompleted, 'knowledge.service', {
          queryLength: query.trim().length,
          hits: result.hits.length,
          conflicts: result.conflicts.length,
          sources: [...new Set(result.hits.map((hit) => hit.source))],
        }),
      );
      return {
        ...result,
        sources: summaries,
      };
    },

    async status(ownerId) {
      const [driveStatus, embedding] = await Promise.all([
        drive.status(ownerId),
        intelligence.embeddingStatus(ownerId),
      ]);
      return {
        sources: await sourceSummaries(ownerId),
        drive: driveStatus,
        embeddings: {
          operational: embedding.operational,
          detail: embedding.detail,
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
