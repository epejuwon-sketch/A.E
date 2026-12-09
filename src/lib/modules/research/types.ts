import type { SearchProviderStatus } from './providers/types';

export const RESEARCH_TYPES = [
  'factual',
  'technical',
  'market',
  'company',
  'product',
  'competitor',
  'funding',
  'scientific',
  'regulatory',
  'historical',
  'comparative',
  'due_diligence',
  'internal_project',
  'general',
] as const;
export type ResearchType = (typeof RESEARCH_TYPES)[number];

export const RESEARCH_MODES = ['internal', 'hybrid'] as const;
export type ResearchMode = (typeof RESEARCH_MODES)[number];

export const RESEARCH_STATUSES = [
  'draft',
  'planned',
  'running',
  'paused',
  'completed',
  'failed',
  'cancelled',
  'needs_review',
  'blocked',
  'archived',
] as const;
export type ResearchStatus = (typeof RESEARCH_STATUSES)[number];

export const RESEARCH_STAGES = [
  'created',
  'planned',
  'internal_knowledge',
  'searching',
  'retrieving',
  'extracting',
  'comparing',
  'synthesizing',
  'completed',
  'blocked',
  'failed',
  'cancelled',
] as const;
export type ResearchStage = (typeof RESEARCH_STAGES)[number];

export const RESEARCH_SOURCE_KINDS = [
  'web',
  'memory',
  'project',
  'document',
  'drive',
  'conversation',
  'research_report',
] as const;
export type ResearchSourceKind = (typeof RESEARCH_SOURCE_KINDS)[number];

export const RESEARCH_SOURCE_CATEGORIES = [
  'government',
  'academic',
  'official',
  'news',
  'industry',
  'community',
  'reference',
  'internal',
  'unknown',
] as const;
export type ResearchSourceCategory = (typeof RESEARCH_SOURCE_CATEGORIES)[number];

export const RESEARCH_SOURCE_VERIFICATIONS = [
  'retrieved',
  'search_snippet',
  'owner_approved',
  'owner_stated',
  'document',
  'assistant_unverified',
  'internal',
  'unavailable',
] as const;
export type ResearchSourceVerification = (typeof RESEARCH_SOURCE_VERIFICATIONS)[number];

export const RESEARCH_RELIABILITY_LABELS = [
  'high',
  'moderate',
  'limited',
  'unknown',
  'owner_verified',
] as const;
export type ResearchReliability = (typeof RESEARCH_RELIABILITY_LABELS)[number];

export const RESEARCH_STALENESS = ['fresh', 'stale', 'unknown', 'not_applicable'] as const;
export type ResearchStaleness = (typeof RESEARCH_STALENESS)[number];

export const RESEARCH_SOURCE_STATES = ['retrieved', 'unavailable', 'rejected', 'internal'] as const;
export type ResearchSourceState = (typeof RESEARCH_SOURCE_STATES)[number];

export const RESEARCH_EVIDENCE_VERIFICATIONS = [
  'unverified',
  'corroborated',
  'single_source',
  'conflicting',
  'internal',
] as const;
export type ResearchEvidenceVerification = (typeof RESEARCH_EVIDENCE_VERIFICATIONS)[number];

export const RESEARCH_CONFIDENCE = ['high', 'moderate', 'low', 'unknown'] as const;
export type ResearchConfidence = (typeof RESEARCH_CONFIDENCE)[number];

export const RESEARCH_FINDING_STATUSES = [
  'corroborated',
  'single_source',
  'conflicting',
  'insufficient',
] as const;
export type ResearchFindingStatus = (typeof RESEARCH_FINDING_STATUSES)[number];

export const RESEARCH_QUESTION_STATUSES = [
  'pending',
  'searching',
  'answered',
  'insufficient',
  'conflicting',
  'skipped',
] as const;
export type ResearchQuestionStatus = (typeof RESEARCH_QUESTION_STATUSES)[number];

export const RESEARCH_SEARCH_STATUSES = [
  'pending',
  'running',
  'completed',
  'failed',
  'cancelled',
] as const;
export type ResearchSearchStatus = (typeof RESEARCH_SEARCH_STATUSES)[number];

export const RESEARCH_FRESHNESS = ['current', 'historical', 'mixed', 'unspecified'] as const;
export type ResearchFreshness = (typeof RESEARCH_FRESHNESS)[number];

export interface ResearchScope {
  geographic: string | null;
  timeRange: string | null;
  freshness: ResearchFreshness;
  sourceCategories: ResearchSourceCategory[];
  notes: string[];
}

export interface ResearchQuestion {
  id: string;
  researchId: string;
  ownerId: string;
  sequence: number;
  question: string;
  rationale: string;
  sourceTypes: ResearchSourceCategory[];
  status: ResearchQuestionStatus;
  answer: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ResearchPlan {
  objective: string;
  title: string;
  researchType: ResearchType;
  mode: ResearchMode;
  scope: ResearchScope;
  questions: Array<{
    question: string;
    rationale: string;
    sourceTypes: ResearchSourceCategory[];
  }>;
  requiredEvidence: string[];
  sourceCategories: ResearchSourceCategory[];
  deliverables: string[];
  limitations: string[];
  methodology: string;
  requiresClarification: boolean;
  clarificationQuestion: string | null;
}

export interface ResearchSourceAssessment {
  category: ResearchSourceCategory;
  primarySource: boolean;
  reliability: ResearchReliability;
  independenceKey: string;
  staleness: ResearchStaleness;
  suspiciousContent: boolean;
  rationale: string[];
}

export interface ResearchSourceRecord {
  id: string;
  researchId: string;
  ownerId: string;
  questionId: string | null;
  kind: ResearchSourceKind;
  url: string | null;
  canonicalUrl: string | null;
  title: string;
  publisher: string | null;
  publishedAt: string | null;
  sourceUpdatedAt: string | null;
  retrievedAt: string;
  verification: ResearchSourceVerification;
  category: ResearchSourceCategory;
  primarySource: boolean;
  reliability: ResearchReliability;
  staleness: ResearchStaleness;
  suspiciousContent: boolean;
  assessment: ResearchSourceAssessment;
  excerpt: string;
  contentHash: string | null;
  contentChars: number;
  state: ResearchSourceState;
  errorCode: string | null;
  createdAt: string;
}

export interface ResearchEvidenceRecord {
  id: string;
  researchId: string;
  ownerId: string;
  sourceId: string;
  questionId: string | null;
  claim: string;
  excerpt: string;
  location: string;
  extractionMethod: string;
  verificationState: ResearchEvidenceVerification;
  confidence: ResearchConfidence;
  createdAt: string;
}

export interface ResearchConflict {
  reason: string;
  leftEvidenceId: string;
  rightEvidenceId: string;
  leftSourceId: string;
  rightSourceId: string;
}

export interface ResearchFindingRecord {
  id: string;
  researchId: string;
  ownerId: string;
  questionId: string | null;
  statement: string;
  status: ResearchFindingStatus;
  confidence: ResearchConfidence;
  evidenceIds: string[];
  conflict: ResearchConflict | null;
  createdAt: string;
  updatedAt: string;
}

export interface ResearchCitationRecord {
  id: string;
  researchId: string;
  ownerId: string;
  evidenceId: string;
  sourceId: string;
  claim: string;
  createdAt: string;
}

export interface ResearchReportRecord {
  id: string;
  researchId: string;
  ownerId: string;
  version: number;
  markdown: string;
  findings: ResearchFindingRecord[];
  limitations: string[];
  citations: ResearchCitationRecord[];
  generatedAt: string;
  createdAt: string;
}

export interface ResearchEventRecord {
  id: string;
  researchId: string;
  ownerId: string;
  topic: string;
  stage: ResearchStage;
  payload: Record<string, unknown>;
  correlationId: string;
  createdAt: string;
}

export interface ResearchSearchRecord {
  id: string;
  researchId: string;
  ownerId: string;
  questionId: string | null;
  query: string;
  provider: string;
  status: ResearchSearchStatus;
  resultCount: number;
  errorCode: string | null;
  startedAt: string | null;
  completedAt: string | null;
  createdAt: string;
}

export interface ResearchProgress {
  stage: ResearchStage;
  message: string;
  questionsTotal: number;
  questionsCompleted: number;
  searchesCompleted: number;
  searchesFailed: number;
  sourcesDiscovered: number;
  sourcesRetrieved: number;
  sourcesUnavailable: number;
  evidenceCount: number;
  conflicts: number;
  updatedAt: string;
}

export interface ResearchProjectRecord {
  id: string;
  ownerId: string;
  title: string;
  objective: string;
  researchType: ResearchType;
  mode: ResearchMode;
  status: ResearchStatus;
  stage: ResearchStage;
  scope: ResearchScope;
  plan: ResearchPlan;
  progress: ResearchProgress;
  limitations: string[];
  provider: string | null;
  model: string | null;
  searchProvider: string | null;
  parentResearchId: string | null;
  correlationId: string;
  idempotencyKey: string | null;
  reportVersion: number;
  cancelRequested: boolean;
  errorCode: string | null;
  errorDetail: string | null;
  startedAt: string | null;
  completedAt: string | null;
  cancelledAt: string | null;
  archivedAt: string | null;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ResearchDetail extends ResearchProjectRecord {
  questions: ResearchQuestion[];
  searches: ResearchSearchRecord[];
  sources: ResearchSourceRecord[];
  evidence: ResearchEvidenceRecord[];
  findings: ResearchFindingRecord[];
  citations: ResearchCitationRecord[];
  reports: ResearchReportRecord[];
  latestReport: ResearchReportRecord | null;
  events: ResearchEventRecord[];
}

export interface ResearchListResult {
  items: ResearchProjectRecord[];
  total: number;
}

export interface ResearchStorageStatus {
  state: 'ready' | 'error';
  detail: string;
  projects: number;
  sources: number;
  evidence: number;
}

export interface CreateResearchInput {
  title?: string;
  objective: string;
  mode?: ResearchMode;
  scope?: Partial<ResearchScope>;
  idempotencyKey?: string;
  parentResearchId?: string;
}

export interface UpdateResearchInput {
  title?: string;
  objective?: string;
  mode?: ResearchMode;
  scope?: Partial<ResearchScope>;
  questions?: Array<{
    question: string;
    rationale?: string;
    sourceTypes?: ResearchSourceCategory[];
  }>;
}

export interface ListResearchOptions {
  status?: ResearchStatus | null;
  limit?: number;
  includeArchived?: boolean;
}

export interface CreateProjectRecordInput {
  id: string;
  ownerId: string;
  title: string;
  objective: string;
  researchType: ResearchType;
  mode: ResearchMode;
  status: ResearchStatus;
  stage: ResearchStage;
  scope: ResearchScope;
  plan: ResearchPlan;
  limitations: string[];
  provider: string | null;
  model: string | null;
  searchProvider: string | null;
  parentResearchId: string | null;
  correlationId: string;
  idempotencyKey: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface UpdateProjectRecordInput {
  title?: string;
  objective?: string;
  mode?: ResearchMode;
  status?: ResearchStatus;
  stage?: ResearchStage;
  scope?: ResearchScope;
  plan?: ResearchPlan;
  progress?: ResearchProgress;
  limitations?: string[];
  provider?: string | null;
  model?: string | null;
  searchProvider?: string | null;
  reportVersion?: number;
  cancelRequested?: boolean;
  errorCode?: string | null;
  errorDetail?: string | null;
  startedAt?: string | null;
  completedAt?: string | null;
  cancelledAt?: string | null;
  archivedAt?: string | null;
  deletedAt?: string | null;
  updatedAt?: string;
}

export interface CreateQuestionRecordInput {
  id: string;
  researchId: string;
  ownerId: string;
  sequence: number;
  question: string;
  rationale: string;
  sourceTypes: ResearchSourceCategory[];
  status: ResearchQuestionStatus;
  answer: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateSearchRecordInput {
  id: string;
  researchId: string;
  ownerId: string;
  questionId: string | null;
  query: string;
  provider: string;
  status: ResearchSearchStatus;
  resultCount: number;
  errorCode: string | null;
  startedAt: string | null;
  completedAt: string | null;
  createdAt: string;
}

export interface CreateSourceRecordInput {
  id: string;
  researchId: string;
  ownerId: string;
  questionId: string | null;
  kind: ResearchSourceKind;
  url: string | null;
  canonicalUrl: string | null;
  title: string;
  publisher: string | null;
  publishedAt: string | null;
  sourceUpdatedAt: string | null;
  retrievedAt: string;
  verification: ResearchSourceVerification;
  assessment: ResearchSourceAssessment;
  excerpt: string;
  contentHash: string | null;
  contentChars: number;
  state: ResearchSourceState;
  errorCode: string | null;
  createdAt: string;
}

export interface CreateEvidenceRecordInput {
  id: string;
  researchId: string;
  ownerId: string;
  sourceId: string;
  questionId: string | null;
  claim: string;
  excerpt: string;
  location: string;
  extractionMethod: string;
  verificationState: ResearchEvidenceVerification;
  confidence: ResearchConfidence;
  createdAt: string;
}

export interface CreateFindingRecordInput {
  id: string;
  researchId: string;
  ownerId: string;
  questionId: string | null;
  statement: string;
  status: ResearchFindingStatus;
  confidence: ResearchConfidence;
  evidenceIds: string[];
  conflict: ResearchConflict | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateCitationRecordInput {
  id: string;
  researchId: string;
  ownerId: string;
  evidenceId: string;
  sourceId: string;
  claim: string;
  createdAt: string;
}

export interface CreateReportRecordInput {
  id: string;
  researchId: string;
  ownerId: string;
  version: number;
  markdown: string;
  findings: ResearchFindingRecord[];
  limitations: string[];
  citations: ResearchCitationRecord[];
  generatedAt: string;
  createdAt: string;
}

export interface CreateEventRecordInput {
  id: string;
  researchId: string;
  ownerId: string;
  topic: string;
  stage: ResearchStage;
  payload: Record<string, unknown>;
  correlationId: string;
  createdAt: string;
}

export interface ResearchRepository {
  describe(ownerId?: string): Promise<ResearchStorageStatus>;
  createProject(input: CreateProjectRecordInput): Promise<ResearchProjectRecord>;
  updateProject(
    ownerId: string,
    researchId: string,
    patch: UpdateProjectRecordInput,
  ): Promise<ResearchProjectRecord>;
  getProject(ownerId: string, researchId: string): Promise<ResearchProjectRecord | null>;
  listProjects(ownerId: string, options?: ListResearchOptions): Promise<ResearchListResult>;
  replaceQuestions(
    ownerId: string,
    researchId: string,
    questions: readonly CreateQuestionRecordInput[],
  ): Promise<ResearchQuestion[]>;
  listQuestions(ownerId: string, researchId: string): Promise<ResearchQuestion[]>;
  updateQuestion(
    ownerId: string,
    questionId: string,
    patch: { status?: ResearchQuestionStatus; answer?: string | null },
  ): Promise<ResearchQuestion | null>;
  createSearch(input: CreateSearchRecordInput): Promise<ResearchSearchRecord>;
  updateSearch(
    ownerId: string,
    searchId: string,
    patch: {
      status?: ResearchSearchStatus;
      resultCount?: number;
      errorCode?: string | null;
      completedAt?: string | null;
    },
  ): Promise<ResearchSearchRecord | null>;
  listSearches(ownerId: string, researchId: string): Promise<ResearchSearchRecord[]>;
  createSource(input: CreateSourceRecordInput): Promise<ResearchSourceRecord>;
  listSources(ownerId: string, researchId: string): Promise<ResearchSourceRecord[]>;
  getSource(ownerId: string, sourceId: string): Promise<ResearchSourceRecord | null>;
  createEvidence(input: CreateEvidenceRecordInput): Promise<ResearchEvidenceRecord>;
  listEvidence(ownerId: string, researchId: string): Promise<ResearchEvidenceRecord[]>;
  createFinding(input: CreateFindingRecordInput): Promise<ResearchFindingRecord>;
  listFindings(ownerId: string, researchId: string): Promise<ResearchFindingRecord[]>;
  createCitation(input: CreateCitationRecordInput): Promise<ResearchCitationRecord>;
  listCitations(ownerId: string, researchId: string): Promise<ResearchCitationRecord[]>;
  createReport(input: CreateReportRecordInput): Promise<ResearchReportRecord>;
  listReports(ownerId: string, researchId: string): Promise<ResearchReportRecord[]>;
  searchReports(ownerId: string, query: string, limit?: number): Promise<ResearchReportRecord[]>;
  appendEvent(input: CreateEventRecordInput): Promise<ResearchEventRecord>;
  listEvents(ownerId: string, researchId: string, limit?: number): Promise<ResearchEventRecord[]>;
}

export interface ResearchStatusSummary {
  storage: ResearchStorageStatus;
  searchProvider: SearchProviderStatus;
  active: number;
  completed: number;
  needsReview: number;
  blocked: number;
  total: number;
}

export interface ResearchExport {
  filename: string;
  markdown: string;
}
