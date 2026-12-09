import type { ConversationRepository } from '@/lib/modules/conversation';
import type { DocumentRepository } from '@/lib/modules/documents';
import type { MemoryRecord, MemoryRepository } from '@/lib/modules/memory';
import type { ResearchRepository } from '@/lib/modules/research';

import type { KnowledgeSourceKind } from '../types';
import { candidateKey, excerpt, stripMarkdown, type KnowledgeCandidate } from './candidates';
import { expandedQueryTerms } from './query';
import type { KnowledgeQueryUnderstanding } from './types';

export interface KnowledgeSourceRepositories {
  memory: MemoryRepository;
  documents: DocumentRepository;
  conversations: ConversationRepository;
  research: ResearchRepository;
}

export interface CollectCandidatesInput {
  ownerId: string;
  sources: ReadonlySet<KnowledgeSourceKind>;
  understanding: KnowledgeQueryUnderstanding;
  repositories: KnowledgeSourceRepositories;
  excludeConversationId?: string;
  maxDocuments?: number;
  maxConversations?: number;
  maxResearch?: number;
}

function memoryCandidate(record: MemoryRecord): KnowledgeCandidate {
  const project = typeof record.attributes.project === 'string' ? record.attributes.project : null;
  const source: KnowledgeSourceKind =
    record.category === 'project' || project ? 'project' : 'memory';
  return {
    key: candidateKey(source, record.id),
    source,
    id: record.id,
    chunkId: null,
    title: record.title,
    content: record.content,
    excerpt: excerpt(record.content),
    project,
    category: record.categoryDetail ?? record.category,
    verification:
      record.verificationState === 'unverified'
        ? 'assistant_unverified'
        : record.approvalState === 'approved'
          ? 'owner_approved'
          : 'owner_stated',
    provenance: record.provenance,
    sourceRef: {
      kind: source,
      id: record.id,
      conversationId: record.sourceConversationId ?? undefined,
      messageId: record.sourceMessageId ?? undefined,
      url: record.sourceConversationId ? `/chat/${record.sourceConversationId}` : undefined,
    },
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    publishedAt: null,
    indexedAt: null,
    verifiedAt:
      typeof record.attributes.verifiedAt === 'string' ? record.attributes.verifiedAt : null,
    expiresAt: record.expiresAt,
    supersededBy: record.supersededBy,
    archived: Boolean(record.archivedAt),
    statusHint:
      typeof record.attributes.status === 'string'
        ? record.attributes.status
        : typeof record.attributes.value === 'string'
          ? record.attributes.value
          : record.verificationState,
    importance: record.importance,
    reliability: record.sourceReliability,
    approved: record.approvalState === 'approved',
    attributes: record.attributes,
    heading: null,
    sectionPath: null,
    charStart: null,
    charEnd: null,
  };
}

export async function collectCandidates(
  input: CollectCandidatesInput,
): Promise<KnowledgeCandidate[]> {
  const { ownerId, sources, understanding, repositories } = input;
  const candidates: KnowledgeCandidate[] = [];
  const tasks: Array<Promise<void>> = [];

  if (sources.has('memory') || sources.has('project')) {
    tasks.push(
      (async () => {
        const result = await repositories.memory.list(ownerId, {
          limit: 500,
          includePending: false,
        });
        for (const record of result.items) {
          if (record.deletedAt || record.archivedAt) continue;
          const candidate = memoryCandidate(record);
          if (!sources.has(candidate.source)) continue;
          candidates.push(candidate);
        }
      })(),
    );
  }

  if (sources.has('document') || sources.has('drive')) {
    tasks.push(
      (async () => {
        const chunks = await repositories.documents.listChunks(ownerId, {
          limit: input.maxDocuments ?? 500,
        });
        for (const entry of chunks) {
          const source: KnowledgeSourceKind =
            entry.document.sourceType === 'drive' ? 'drive' : 'document';
          if (!sources.has(source)) continue;
          const project =
            typeof entry.document.metadata.project === 'string'
              ? entry.document.metadata.project
              : null;
          candidates.push({
            key: candidateKey(source, entry.document.id, entry.chunk.id),
            source,
            id: entry.document.id,
            chunkId: entry.chunk.id,
            title: entry.document.name,
            content: entry.chunk.content,
            excerpt: excerpt(entry.chunk.content),
            project,
            category: entry.chunk.sectionPath ?? entry.document.sourceType,
            verification: 'document',
            provenance: entry.document.provenance,
            sourceRef: {
              kind: source,
              id: entry.document.id,
              documentId: entry.document.id,
              url: `/api/knowledge/sources/${entry.document.id}`,
            },
            createdAt: entry.document.createdAt,
            updatedAt: entry.document.updatedAt,
            publishedAt: entry.document.modifiedAt,
            indexedAt: entry.document.indexedAt,
            verifiedAt: null,
            expiresAt: null,
            supersededBy: null,
            archived: false,
            statusHint: entry.document.indexingStatus,
            importance: 0.55,
            reliability: source === 'drive' ? 0.7 : 0.65,
            approved: true,
            attributes: entry.document.metadata,
            heading: entry.chunk.heading ?? null,
            sectionPath: entry.chunk.sectionPath ?? null,
            charStart: entry.chunk.charStart ?? null,
            charEnd: entry.chunk.charEnd ?? null,
          });
        }
      })(),
    );
  }

  if (sources.has('conversation')) {
    tasks.push(
      (async () => {
        const terms = expandedQueryTerms(understanding).slice(0, 24).join(' ');
        const hits = await repositories.conversations.searchMessages(
          ownerId,
          terms || understanding.raw,
          input.maxConversations ?? 30,
        );
        for (const hit of hits) {
          if (hit.conversationId === input.excludeConversationId) continue;
          candidates.push({
            key: candidateKey('conversation', `${hit.conversationId}:${hit.messageId}`),
            source: 'conversation',
            id: `${hit.conversationId}:${hit.messageId}`,
            chunkId: null,
            title: hit.conversationTitle,
            content: hit.content,
            excerpt: excerpt(hit.content),
            project: null,
            category: hit.role === 'user' ? 'owner message' : 'assistant message',
            verification:
              hit.verification === 'user_stated' ? 'owner_stated' : 'assistant_unverified',
            provenance: `Conversation ${hit.conversationId}`,
            sourceRef: {
              kind: 'conversation',
              id: hit.conversationId,
              conversationId: hit.conversationId,
              messageId: hit.messageId,
              url: `/chat/${hit.conversationId}`,
            },
            createdAt: hit.createdAt,
            updatedAt: hit.createdAt,
            publishedAt: null,
            indexedAt: null,
            verifiedAt: null,
            expiresAt: null,
            supersededBy: null,
            archived: false,
            statusHint: null,
            importance: 0.45,
            reliability: hit.verification === 'user_stated' ? 0.65 : 0.4,
            approved: true,
            attributes: {},
            heading: null,
            sectionPath: null,
            charStart: null,
            charEnd: null,
          });
        }
      })(),
    );
  }

  if (sources.has('research') || sources.has('research_evidence')) {
    tasks.push(
      (async () => {
        const [reports, evidence] = await Promise.all([
          sources.has('research')
            ? repositories.research.listRecentReports(ownerId, input.maxResearch ?? 20)
            : Promise.resolve([]),
          sources.has('research_evidence')
            ? repositories.research.listRecentEvidence(ownerId, input.maxResearch ?? 30)
            : Promise.resolve([]),
        ]);
        for (const entry of reports) {
          const text = stripMarkdown(entry.report.markdown);
          candidates.push({
            key: candidateKey('research', entry.report.id),
            source: 'research',
            id: entry.report.id,
            chunkId: null,
            title: `${entry.project.title} — research report v${entry.report.version}`,
            content: text.slice(0, 20_000),
            excerpt: excerpt(text),
            project: entry.project.title,
            category: entry.project.researchType,
            verification: 'research_report',
            provenance: `Research report v${entry.report.version} for ${entry.project.title}`,
            sourceRef: {
              kind: 'research',
              id: entry.report.id,
              url: `/research/${entry.project.id}`,
            },
            createdAt: entry.report.createdAt,
            updatedAt: entry.report.generatedAt,
            publishedAt: entry.report.generatedAt,
            indexedAt: null,
            verifiedAt: null,
            expiresAt: null,
            supersededBy: null,
            archived: entry.project.status === 'archived',
            statusHint: entry.project.status,
            importance: 0.8,
            reliability: 0.75,
            approved: true,
            attributes: { researchId: entry.project.id, version: entry.report.version },
            heading: null,
            sectionPath: null,
            charStart: null,
            charEnd: null,
          });
        }
        for (const entry of evidence) {
          candidates.push({
            key: candidateKey('research_evidence', entry.evidence.id),
            source: 'research_evidence',
            id: entry.evidence.id,
            chunkId: null,
            title: `${entry.project.title} — evidence`,
            content: `${entry.evidence.claim} ${entry.evidence.excerpt}`.trim(),
            excerpt: excerpt(`${entry.evidence.claim} ${entry.evidence.excerpt}`),
            project: entry.project.title,
            category: entry.evidence.verificationState,
            verification: 'research_evidence',
            provenance: entry.source?.publisher
              ? `Research evidence from ${entry.source.publisher}`
              : `Research evidence for ${entry.project.title}`,
            sourceRef: {
              kind: 'research_evidence',
              id: entry.evidence.id,
              url: `/research/${entry.project.id}`,
            },
            createdAt: entry.evidence.createdAt,
            updatedAt: entry.evidence.createdAt,
            publishedAt: entry.source?.publishedAt ?? null,
            indexedAt: null,
            verifiedAt: null,
            expiresAt: null,
            supersededBy: null,
            archived: entry.project.status === 'archived',
            statusHint: entry.evidence.verificationState,
            importance: 0.7,
            reliability:
              entry.evidence.confidence === 'high'
                ? 0.85
                : entry.evidence.confidence === 'moderate'
                  ? 0.65
                  : entry.evidence.confidence === 'low'
                    ? 0.4
                    : 0.3,
            approved: true,
            attributes: { researchId: entry.project.id },
            heading: null,
            sectionPath: null,
            charStart: null,
            charEnd: null,
          });
        }
      })(),
    );
  }

  await Promise.all(tasks);
  return candidates;
}
