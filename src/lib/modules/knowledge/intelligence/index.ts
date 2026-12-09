export { assembleContext, buildKnowledgeContextText, explainRetrieval } from './context';
export type { AssembleContextOptions } from './context';
export {
  createGeminiEmbeddingProvider,
  getKnowledgeEmbeddingProvider,
  resetKnowledgeEmbeddingProviderForTests,
} from './embeddings';
export type { GeminiEmbeddingClient, GeminiEmbeddingOptions } from './embeddings';
export {
  createKnowledgeIntelligenceService,
  getKnowledgeIntelligenceService,
  resetKnowledgeIntelligenceServiceForTests,
} from './service';
export type {
  KnowledgeIntelligenceService,
  KnowledgeIntelligenceServiceOptions,
  KnowledgeSearchExtended,
} from './service';
export {
  createSqliteKnowledgeIntelligenceRepository,
  getKnowledgeIntelligenceRepository,
  resetKnowledgeIntelligenceRepositoryForTests,
} from './repository';
export type { KnowledgeIntelligenceRepository } from './repository';
export { understandQuery, expandedQueryTerms } from './query';
export { rankCandidates, categoryForHit } from './ranking';
export { detectConflicts } from './conflicts';
export type { KnowledgeCandidate } from './candidates';
export { assessFreshness, temporalStateFor } from './temporal';
export { cosine, indexKnowledgeEmbeddings, knowledgeEmbeddingStatus } from './semantic';
export type { IndexEmbeddingsResult, SemanticResult } from './semantic';
export type {
  CreateKnowledgeRelationshipInput,
  KnowledgeAuditInput,
  KnowledgeConflictRecord,
  KnowledgeConflictType,
  KnowledgeContextBudget,
  KnowledgeContextBundle,
  KnowledgeContextCategory,
  KnowledgeContextItem,
  KnowledgeEmbeddingProvider,
  KnowledgeEmbeddingRecord,
  KnowledgeEmbeddingState,
  KnowledgeEmbeddingStatus,
  KnowledgeEntityRecord,
  KnowledgeEntityType,
  KnowledgeFreshness,
  KnowledgeFreshnessState,
  KnowledgeIntent,
  KnowledgeMissingContext,
  KnowledgeQueryUnderstanding,
  KnowledgeRecordRef,
  KnowledgeRelationshipRecord,
  KnowledgeRelationshipType,
  KnowledgeRelevance,
  KnowledgeRetrievalExplanation,
  KnowledgeRetrievalHit,
  KnowledgeSignal,
  KnowledgeTemporalState,
} from './types';
export { KNOWLEDGE_ENTITY_TYPES, KNOWLEDGE_RELATIONSHIP_TYPES } from './types';
