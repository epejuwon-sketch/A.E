import { createHash } from 'node:crypto';

import type { ConversationRepository } from '@/lib/modules/conversation';
import type { DocumentRepository } from '@/lib/modules/documents';
import type { MemoryRepository } from '@/lib/modules/memory';
import type { ResearchRepository } from '@/lib/modules/research';
import { getServerEnv } from '@/lib/platform/env';

import type { KnowledgeSourceKind } from '../types';
import { candidateKey, type KnowledgeCandidate } from './candidates';
import type { KnowledgeIntelligenceRepository } from './repository';
import type {
  KnowledgeEmbeddingProvider,
  KnowledgeEmbeddingRecord,
  KnowledgeEmbeddingStatus,
} from './types';

export function cosine(left: readonly number[], right: readonly number[]): number {
  if (left.length === 0 || left.length !== right.length) return 0;
  let dot = 0;
  let leftNorm = 0;
  let rightNorm = 0;
  for (let index = 0; index < left.length; index += 1) {
    const a = left[index] ?? 0;
    const b = right[index] ?? 0;
    dot += a * b;
    leftNorm += a * a;
    rightNorm += b * b;
  }
  if (leftNorm === 0 || rightNorm === 0) return 0;
  return dot / (Math.sqrt(leftNorm) * Math.sqrt(rightNorm));
}

export interface SemanticResult {
  operational: boolean;
  detail: string;
  model: string | null;
  scores: Map<string, number>;
}

export async function semanticScoresFor(input: {
  ownerId: string;
  query: string;
  candidates: readonly KnowledgeCandidate[];
  provider: KnowledgeEmbeddingProvider;
  repository: KnowledgeIntelligenceRepository;
}): Promise<SemanticResult> {
  const status = await input.provider.status();
  if (!status.operational) {
    return {
      operational: false,
      detail: status.detail,
      model: status.model,
      scores: new Map(),
    };
  }
  const embeddings = await input.repository.listEmbeddings(input.ownerId, {
    model: status.model,
    status: 'ready',
    limit: 5_000,
  });
  if (embeddings.length === 0) {
    return {
      operational: false,
      detail: 'Semantic retrieval is configured but no owner-scoped embeddings are ready.',
      model: status.model,
      scores: new Map(),
    };
  }
  let queryVector: number[] | undefined;
  try {
    queryVector = (await input.provider.embed([input.query], 'query'))[0];
  } catch {
    return {
      operational: false,
      detail: 'The embedding query failed; lexical and conceptual retrieval remain active.',
      model: status.model,
      scores: new Map(),
    };
  }
  if (!queryVector) {
    return {
      operational: false,
      detail: 'The embedding provider returned no query vector.',
      model: status.model,
      scores: new Map(),
    };
  }
  const byKey = new Map(embeddings.map((embedding) => [embeddingKey(embedding), embedding]));
  const scores = new Map<string, number>();
  for (const candidate of input.candidates) {
    const embedding = byKey.get(candidate.key);
    if (!embedding) continue;
    scores.set(candidate.key, cosine(queryVector, embedding.vector));
  }
  return {
    operational: true,
    detail: `Semantic similarity from ${status.model} over ${scores.size} owner-scoped embeddings.`,
    model: status.model,
    scores,
  };
}

function embeddingKey(embedding: KnowledgeEmbeddingRecord): string {
  return candidateKey(embedding.source.kind, embedding.source.id, embedding.chunkId);
}

export async function knowledgeEmbeddingStatus(input: {
  ownerId: string;
  provider: KnowledgeEmbeddingProvider;
  repository: KnowledgeIntelligenceRepository;
}): Promise<KnowledgeEmbeddingStatus> {
  const [providerStatus, stats] = await Promise.all([
    input.provider.status(),
    input.repository.embeddingStats(input.ownerId, getServerEnv().GEMINI_EMBEDDING_MODEL),
  ]);
  return { ...providerStatus, ...stats };
}

export interface IndexEmbeddingsResult {
  status: KnowledgeEmbeddingStatus;
  indexed: number;
  skipped: number;
  failed: number;
  detail: string;
}

interface EligibleChunk {
  source: KnowledgeSourceKind;
  sourceId: string;
  chunkId: string | null;
  content: string;
  contentHash: string;
}

function hash(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

export async function indexKnowledgeEmbeddings(input: {
  ownerId: string;
  provider: KnowledgeEmbeddingProvider;
  repository: KnowledgeIntelligenceRepository;
  documents: DocumentRepository;
  memory: MemoryRepository;
  research: ResearchRepository;
  conversations?: ConversationRepository;
  maxChunks?: number;
}): Promise<IndexEmbeddingsResult> {
  const env = getServerEnv();
  const providerStatus = await input.provider.status();
  const before = await knowledgeEmbeddingStatus(input);
  if (!providerStatus.operational) {
    return {
      status: before,
      indexed: 0,
      skipped: 0,
      failed: 0,
      detail: providerStatus.detail,
    };
  }
  const maxChunks = Math.min(500, Math.max(1, input.maxChunks ?? env.A_E_KNOWLEDGE_MAX_CHUNKS));
  const chunks: EligibleChunk[] = [];
  const documentChunks = await input.documents.listChunks(input.ownerId, { limit: maxChunks });
  for (const entry of documentChunks) {
    const source: KnowledgeSourceKind =
      entry.document.sourceType === 'drive' ? 'drive' : 'document';
    const content = entry.chunk.content.slice(0, env.A_E_KNOWLEDGE_EMBEDDING_MAX_CHARS);
    chunks.push({
      source,
      sourceId: entry.document.id,
      chunkId: entry.chunk.id,
      content,
      contentHash: hash(content),
    });
    if (chunks.length >= maxChunks) break;
  }
  if (chunks.length < maxChunks) {
    const memories = await input.memory.list(input.ownerId, {
      limit: Math.min(200, maxChunks - chunks.length),
      includePending: false,
    });
    for (const record of memories.items) {
      if (record.deletedAt || record.archivedAt || record.supersededBy) continue;
      const source: KnowledgeSourceKind =
        record.category === 'project' || typeof record.attributes.project === 'string'
          ? 'project'
          : 'memory';
      const content = record.content.slice(0, env.A_E_KNOWLEDGE_EMBEDDING_MAX_CHARS);
      chunks.push({
        source,
        sourceId: record.id,
        chunkId: null,
        content,
        contentHash: hash(content),
      });
      if (chunks.length >= maxChunks) break;
    }
  }
  if (chunks.length < maxChunks) {
    const reports = await input.research.listRecentReports(input.ownerId, 20);
    for (const entry of reports) {
      const content = entry.report.markdown.slice(0, env.A_E_KNOWLEDGE_EMBEDDING_MAX_CHARS);
      chunks.push({
        source: 'research',
        sourceId: entry.report.id,
        chunkId: null,
        content,
        contentHash: hash(content),
      });
      if (chunks.length >= maxChunks) break;
    }
  }

  const existing = await input.repository.listEmbeddings(input.ownerId, {
    model: providerStatus.model,
    limit: 5_000,
  });
  const existingByKey = new Map(existing.map((embedding) => [embeddingKey(embedding), embedding]));
  const pending = chunks.filter((chunk) => {
    const found = existingByKey.get(candidateKey(chunk.source, chunk.sourceId, chunk.chunkId));
    return !found || found.contentHash !== chunk.contentHash || found.status !== 'ready';
  });
  let indexed = 0;
  let failed = 0;
  const batchSize = env.A_E_KNOWLEDGE_EMBEDDING_BATCH;
  for (let start = 0; start < pending.length; start += batchSize) {
    const batch = pending.slice(start, start + batchSize);
    try {
      const vectors = await input.provider.embed(
        batch.map((chunk) => chunk.content),
        'document',
      );
      for (const [index, chunk] of batch.entries()) {
        const vector = vectors[index];
        if (!vector) {
          failed += 1;
          await input.repository.upsertEmbedding(input.ownerId, {
            source: { kind: chunk.source, id: chunk.sourceId },
            chunkId: chunk.chunkId,
            model: providerStatus.model,
            modelVersion: providerStatus.model,
            dimensions: providerStatus.dimensions,
            vector: [],
            contentHash: chunk.contentHash,
            status: 'failed',
            errorCode: 'missing_vector',
          });
          continue;
        }
        await input.repository.upsertEmbedding(input.ownerId, {
          source: { kind: chunk.source, id: chunk.sourceId },
          chunkId: chunk.chunkId,
          model: providerStatus.model,
          modelVersion: providerStatus.model,
          dimensions: providerStatus.dimensions,
          vector,
          contentHash: chunk.contentHash,
          status: 'ready',
        });
        indexed += 1;
      }
    } catch {
      failed += batch.length;
      for (const chunk of batch) {
        await input.repository.upsertEmbedding(input.ownerId, {
          source: { kind: chunk.source, id: chunk.sourceId },
          chunkId: chunk.chunkId,
          model: providerStatus.model,
          modelVersion: providerStatus.model,
          dimensions: providerStatus.dimensions,
          vector: [],
          contentHash: chunk.contentHash,
          status: 'failed',
          errorCode: 'embedding_failed',
        });
      }
    }
  }
  const status = await knowledgeEmbeddingStatus(input);
  return {
    status,
    indexed,
    skipped: chunks.length - pending.length,
    failed,
    detail:
      failed > 0
        ? `${indexed} embeddings indexed, ${failed} failed. Failures are recorded; no vectors were invented.`
        : `${indexed} embeddings indexed, ${chunks.length - pending.length} unchanged.`,
  };
}
