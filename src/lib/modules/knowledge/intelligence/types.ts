import type { KnowledgeHit, KnowledgeSourceKind } from '../types';

export type KnowledgeTemporalState =
  'current' | 'historical' | 'superseded' | 'expired' | 'planned' | 'confirmed' | 'unknown';

export type KnowledgeFreshnessState = 'fresh' | 'stale' | 'expired' | 'unknown' | 'not_applicable';

export interface KnowledgeFreshness {
  state: KnowledgeFreshnessState;
  ageDays: number | null;
  lastUpdatedAt: string | null;
  lastVerifiedAt: string | null;
  lastIndexedAt: string | null;
  publishedAt: string | null;
  expiresAt: string | null;
  reasons: string[];
}

export type KnowledgeSignalName =
  | 'exact_phrase'
  | 'keyword'
  | 'concept'
  | 'project'
  | 'entity'
  | 'title'
  | 'recency'
  | 'importance'
  | 'reliability'
  | 'approval'
  | 'semantic';

export interface KnowledgeSignal {
  name: KnowledgeSignalName;
  weight: number;
  detail: string;
}

export type KnowledgeIntent =
  | 'continue_project'
  | 'recall_decision'
  | 'compare_research'
  | 'find_document'
  | 'project_status'
  | 'constraints'
  | 'missing_context'
  | 'general';

export interface KnowledgeQueryUnderstanding {
  raw: string;
  normalized: string;
  terms: string[];
  phrases: string[];
  concepts: string[];
  projects: string[];
  entities: string[];
  intents: KnowledgeIntent[];
  timeSensitive: boolean;
  semanticQuery: string;
}

export interface KnowledgeRetrievalHit extends KnowledgeHit {
  signals: KnowledgeSignal[];
  reasons: string[];
  temporal: KnowledgeTemporalState;
  temporalReason: string;
  freshness: KnowledgeFreshness;
  semanticScore: number | null;
  entities: string[];
}

export type KnowledgeContextCategory =
  | 'active_project'
  | 'decision'
  | 'constraint'
  | 'memory'
  | 'document'
  | 'conversation'
  | 'research'
  | 'research_evidence'
  | 'status'
  | 'task';

export type KnowledgeRelevance = 'relevant' | 'potentially_relevant';

export interface KnowledgeContextItem {
  hit: KnowledgeRetrievalHit;
  category: KnowledgeContextCategory;
  relevance: KnowledgeRelevance;
}

export interface KnowledgeMissingContext {
  category: KnowledgeContextCategory | 'general';
  reason: string;
  suggestion: string;
}

export type KnowledgeConflictType =
  | 'direct_contradiction'
  | 'competing_value'
  | 'different_period'
  | 'different_definition'
  | 'updated_information'
  | 'unresolved_disagreement'
  | 'apparent_missing_context';

export interface KnowledgeRecordRef {
  kind: KnowledgeSourceKind;
  id: string;
}

export interface KnowledgeConflictRecord {
  id: string;
  ownerId: string;
  left: KnowledgeRecordRef;
  right: KnowledgeRecordRef;
  conflictType: KnowledgeConflictType;
  subject: string;
  reason: string;
  status: 'open' | 'resolved' | 'dismissed';
  provenance: string;
  evidence: string[];
  createdAt: string;
  updatedAt: string;
}

export interface KnowledgeContextBudget {
  maxRecords: number;
  maxChars: number;
  maxPerCategory: number;
  usedRecords: number;
  usedChars: number;
  truncated: boolean;
}

export interface KnowledgeContextBundle {
  query: string;
  understanding: KnowledgeQueryUnderstanding;
  items: KnowledgeContextItem[];
  conflicts: KnowledgeConflictRecord[];
  missing: KnowledgeMissingContext[];
  semantic: {
    operational: boolean;
    detail: string;
    model: string | null;
  };
  budget: KnowledgeContextBudget;
  strategies: string[];
  auditId: string | null;
}

export interface KnowledgeRetrievalExplanation {
  query: string;
  understanding: KnowledgeQueryUnderstanding;
  selected: Array<{
    source: KnowledgeSourceKind;
    id: string;
    title: string;
    score: number;
    reasons: string[];
    temporal: KnowledgeTemporalState;
    freshness: KnowledgeFreshnessState;
  }>;
  excludedCount: number;
  conflicts: number;
  missing: KnowledgeMissingContext[];
  semantic: KnowledgeContextBundle['semantic'];
}

export const KNOWLEDGE_ENTITY_TYPES = [
  'project',
  'organisation',
  'product',
  'person',
  'document',
  'research_topic',
  'technology',
  'funding_programme',
  'concept',
] as const;
export type KnowledgeEntityType = (typeof KNOWLEDGE_ENTITY_TYPES)[number];

export interface KnowledgeEntityRecord {
  id: string;
  ownerId: string;
  entityType: KnowledgeEntityType;
  canonicalName: string;
  normalizedName: string;
  status: 'provisional' | 'confirmed' | 'merged' | 'rejected';
  attributes: Record<string, unknown>;
  provenance: string;
  aliases: string[];
  linkedRecords: KnowledgeRecordRef[];
  createdAt: string;
  updatedAt: string;
}

export const KNOWLEDGE_RELATIONSHIP_TYPES = [
  'supports',
  'contradicts',
  'updates',
  'supersedes',
  'references',
  'belongs_to_project',
  'derived_from',
  'related_to',
  'depends_on',
  'historical_version_of',
] as const;
export type KnowledgeRelationshipType = (typeof KNOWLEDGE_RELATIONSHIP_TYPES)[number];

export interface KnowledgeRelationshipRecord {
  id: string;
  ownerId: string;
  source: KnowledgeRecordRef;
  target: KnowledgeRecordRef;
  relationshipType: KnowledgeRelationshipType;
  provenance: string;
  verificationState: 'inferred' | 'confirmed' | 'rejected';
  evidence: string[];
  createdAt: string;
  updatedAt: string;
}

export interface CreateKnowledgeRelationshipInput {
  source: KnowledgeRecordRef;
  target: KnowledgeRecordRef;
  relationshipType: KnowledgeRelationshipType;
  provenance: string;
  verificationState?: 'inferred' | 'confirmed';
  evidence?: string[];
}

export type KnowledgeEmbeddingState =
  'unconfigured' | 'configured_unverified' | 'connected' | 'degraded' | 'unavailable';

export interface KnowledgeEmbeddingStatus {
  state: KnowledgeEmbeddingState;
  configured: boolean;
  operational: boolean;
  model: string;
  dimensions: number;
  detail: string;
  checkedAt: string;
  lastVerifiedAt: string | null;
  ready: number;
  stale: number;
  failed: number;
}

export interface KnowledgeEmbeddingRecord {
  id: string;
  ownerId: string;
  source: KnowledgeRecordRef;
  chunkId: string | null;
  model: string;
  modelVersion: string;
  dimensions: number;
  vector: number[];
  contentHash: string;
  status: 'pending' | 'ready' | 'failed' | 'stale';
  errorCode: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface KnowledgeEmbeddingProvider {
  status(): Promise<{
    state: KnowledgeEmbeddingState;
    configured: boolean;
    operational: boolean;
    model: string;
    dimensions: number;
    detail: string;
    checkedAt: string;
    lastVerifiedAt: string | null;
  }>;
  verify(): Promise<Awaited<ReturnType<KnowledgeEmbeddingProvider['status']>>>;
  embed(texts: readonly string[], task: 'query' | 'document'): Promise<number[][]>;
}

export interface KnowledgeAuditInput {
  ownerId: string;
  conversationId?: string | null;
  requestId?: string | null;
  query: string;
  strategy: string;
  sourceCounts: Record<string, number>;
  resultCount: number;
  contextChars: number;
  conflictCount: number;
  missing: string[];
}
