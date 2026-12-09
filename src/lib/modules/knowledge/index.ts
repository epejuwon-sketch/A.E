export {
  createKnowledgeService,
  getKnowledgeService,
  resetKnowledgeServiceForTests,
} from './service';
export type { KnowledgeService, KnowledgeServiceOptions } from './service';
export type {
  KnowledgeConflict,
  KnowledgeHit,
  KnowledgeSearchOptions,
  KnowledgeSearchResult,
  KnowledgeSourceKind,
  KnowledgeSourceRef,
  KnowledgeSourceSummary,
  KnowledgeStatus,
  KnowledgeVerification,
} from './types';
export * from './intelligence';
