import type { PlanDetail, PlanningResult } from '@/lib/modules/planning';
import type {
  CreateResearchMonitorInput,
  ResearchDetail,
  ResearchMonitor,
  ResearchProjectRecord,
  ResearchStatusSummary,
} from '@/lib/modules/research';

export const BUSINESS_STAGES = ['idea', 'early', 'growth', 'mature'] as const;
export type BusinessStage = (typeof BUSINESS_STAGES)[number];

export const EVIDENCE_LEVELS = [
  'verified',
  'source_reported',
  'estimate',
  'hypothesis',
  'unknown',
] as const;
export type EvidenceLevel = (typeof EVIDENCE_LEVELS)[number];

export const CONFIDENCE_LEVELS = ['strong', 'likely', 'possible', 'unverified'] as const;
export type BusinessConfidence = (typeof CONFIDENCE_LEVELS)[number];

export const MARKET_RESEARCH_KINDS = [
  'industry',
  'market_trends',
  'customer_problems',
  'segmentation',
  'geographic',
  'demand',
  'regulatory',
  'technology',
  'pricing',
  'business_models',
  'market_entry',
] as const;
export type MarketResearchKind = (typeof MARKET_RESEARCH_KINDS)[number];

export const BUSINESS_RESEARCH_STATUSES = [
  'planned',
  'running',
  'paused',
  'completed',
  'needs_review',
  'failed',
  'blocked',
  'cancelled',
] as const;
export type BusinessResearchStatus = (typeof BUSINESS_RESEARCH_STATUSES)[number];

export const OBSERVATION_TYPES = [
  'announcement',
  'product_change',
  'market_expansion',
  'partnership',
  'pricing_change',
  'funding',
  'other',
] as const;
export type ObservationType = (typeof OBSERVATION_TYPES)[number];

export const CUSTOMER_RESEARCH_STATUSES = [
  'hypothesis',
  'researching',
  'validated',
  'dismissed',
] as const;
export type CustomerResearchStatus = (typeof CUSTOMER_RESEARCH_STATUSES)[number];

export const BUSINESS_MODEL_TYPES = [
  'subscription',
  'marketplace',
  'saas',
  'transaction',
  'enterprise',
  'advertising',
  'service',
  'licensing',
  'freemium',
  'hybrid',
] as const;
export type BusinessModelType = (typeof BUSINESS_MODEL_TYPES)[number];

export const OPPORTUNITY_TYPES = [
  'underserved_need',
  'geographic_expansion',
  'partnership',
  'product_category',
  'pricing',
  'distribution',
  'industry_demand',
  'efficiency',
] as const;
export type OpportunityType = (typeof OPPORTUNITY_TYPES)[number];

export const DIFFICULTY_LEVELS = ['low', 'medium', 'high'] as const;
export type Difficulty = (typeof DIFFICULTY_LEVELS)[number];

export const OPPORTUNITY_STATUSES = ['saved', 'converted', 'dismissed'] as const;
export type OpportunityStatus = (typeof OPPORTUNITY_STATUSES)[number];

export const GROWTH_HORIZONS = ['short', 'medium', 'long'] as const;
export type GrowthHorizon = (typeof GROWTH_HORIZONS)[number];

export const GROWTH_PLAN_STATUSES = [
  'draft',
  'active',
  'blocked',
  'completed',
  'cancelled',
] as const;
export type GrowthPlanStatus = (typeof GROWTH_PLAN_STATUSES)[number];

export const MILESTONE_STATUSES = ['pending', 'in_progress', 'completed', 'blocked'] as const;
export type MilestoneStatus = (typeof MILESTONE_STATUSES)[number];

export const EXPERIMENT_STATUSES = ['planned', 'running', 'completed', 'cancelled'] as const;
export type ExperimentStatus = (typeof EXPERIMENT_STATUSES)[number];

export const REPORT_TYPES = [
  'market_intelligence',
  'competitor_comparison',
  'customer_demand',
  'business_model',
  'marketing_strategy',
  'growth_opportunity',
  'geographic_expansion',
  'industry_monitoring',
] as const;
export type ReportType = (typeof REPORT_TYPES)[number];

export const MONITOR_TYPES = [
  'competitor_announcements',
  'product_changes',
  'industry',
  'regulatory',
  'market_trends',
  'funding',
  'new_entrants',
  'pricing',
] as const;
export type MonitorType = (typeof MONITOR_TYPES)[number];

export const MONITOR_CADENCES = ['manual', 'daily', 'weekly'] as const;
export type MonitorCadence = (typeof MONITOR_CADENCES)[number];

export const MONITOR_STATUSES = ['active', 'paused', 'archived', 'error'] as const;
export type MonitorStatus = (typeof MONITOR_STATUSES)[number];

export interface BusinessEvidenceItem {
  claim: string;
  sourceUrl: string | null;
  sourceTitle: string | null;
  researchId: string | null;
  evidenceId: string | null;
}

export interface BusinessWorkspaceRecord {
  id: string;
  ownerId: string;
  name: string;
  businessName: string;
  description: string;
  industry: string | null;
  geography: string | null;
  stage: BusinessStage;
  targetCustomer: string | null;
  businessModel: string | null;
  websiteUrl: string | null;
  currency: string;
  objectives: string[];
  constraints: string[];
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateWorkspaceInput {
  name: string;
  businessName: string;
  description?: string;
  industry?: string | null;
  geography?: string | null;
  stage?: BusinessStage;
  targetCustomer?: string | null;
  businessModel?: string | null;
  websiteUrl?: string | null;
  currency?: string;
  objectives?: string[];
  constraints?: string[];
}

export interface UpdateWorkspaceInput {
  name?: string;
  businessName?: string;
  description?: string;
  industry?: string | null;
  geography?: string | null;
  stage?: BusinessStage;
  targetCustomer?: string | null;
  businessModel?: string | null;
  websiteUrl?: string | null;
  currency?: string;
  objectives?: string[];
  constraints?: string[];
}

export interface MarketResearchRecord {
  id: string;
  ownerId: string;
  workspaceId: string;
  title: string;
  researchKind: MarketResearchKind;
  industry: string | null;
  country: string | null;
  region: string | null;
  customerSegment: string | null;
  productCategory: string | null;
  businessModel: string | null;
  problem: string | null;
  objective: string;
  status: BusinessResearchStatus;
  researchId: string | null;
  errorDetail: string | null;
  lastSyncedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateMarketResearchInput {
  title?: string;
  researchKind: MarketResearchKind;
  industry?: string | null;
  country?: string | null;
  region?: string | null;
  customerSegment?: string | null;
  productCategory?: string | null;
  businessModel?: string | null;
  problem?: string | null;
  objective?: string | null;
}

export interface CompetitorRecord {
  id: string;
  ownerId: string;
  workspaceId: string;
  name: string;
  websiteUrl: string | null;
  industry: string | null;
  geography: string | null;
  products: string[];
  customerSegments: string[];
  pricingSummary: string | null;
  positioning: string | null;
  businessModel: string | null;
  strengths: string[];
  weaknesses: string[];
  risks: string[];
  evidenceLevel: EvidenceLevel;
  sourceUrl: string | null;
  researchId: string | null;
  lastCheckedAt: string | null;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateCompetitorInput {
  name: string;
  websiteUrl?: string | null;
  industry?: string | null;
  geography?: string | null;
  products?: string[];
  customerSegments?: string[];
  pricingSummary?: string | null;
  positioning?: string | null;
  businessModel?: string | null;
  strengths?: string[];
  weaknesses?: string[];
  risks?: string[];
  evidenceLevel?: EvidenceLevel;
  sourceUrl?: string | null;
}

export interface UpdateCompetitorInput extends Partial<CreateCompetitorInput> {
  archived?: boolean;
}

export interface CompetitorObservationRecord {
  id: string;
  ownerId: string;
  competitorId: string;
  observationType: ObservationType;
  title: string;
  summary: string;
  sourceUrl: string | null;
  sourceTitle: string | null;
  observedAt: string | null;
  evidenceLevel: EvidenceLevel;
  researchId: string | null;
  fingerprint: string;
  createdAt: string;
}

export interface CreateObservationInput {
  observationType: ObservationType;
  title: string;
  summary: string;
  sourceUrl?: string | null;
  sourceTitle?: string | null;
  observedAt?: string | null;
  evidenceLevel?: EvidenceLevel;
}

export interface CompetitorComparisonRow {
  competitorId: string;
  name: string;
  websiteUrl: string | null;
  industry: string | null;
  geography: string | null;
  positioning: string | null;
  pricingSummary: string | null;
  businessModel: string | null;
  products: string[];
  customerSegments: string[];
  strengths: string[];
  weaknesses: string[];
  risks: string[];
  evidenceLevel: EvidenceLevel;
  observationCount: number;
  latestObservationAt: string | null;
  researchId: string | null;
}

export interface CompetitorComparison {
  workspaceId: string;
  competitors: CompetitorComparisonRow[];
  sources: Array<{ title: string; url: string; competitorId: string; researchId: string | null }>;
  unknowns: string[];
  disclaimer: string;
  generatedAt: string;
}

export interface CustomerResearchRecord {
  id: string;
  ownerId: string;
  workspaceId: string;
  segmentName: string;
  geography: string | null;
  problemStatement: string;
  observedEvidence: BusinessEvidenceItem[];
  inferredCharacteristics: string[];
  persona: Record<string, unknown>;
  evidenceLevel: EvidenceLevel;
  confidence: BusinessConfidence;
  status: CustomerResearchStatus;
  researchId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateCustomerResearchInput {
  segmentName: string;
  geography?: string | null;
  problemStatement: string;
  observedEvidence?: BusinessEvidenceItem[];
  inferredCharacteristics?: string[];
  persona?: Record<string, unknown>;
  evidenceLevel?: EvidenceLevel;
  confidence?: BusinessConfidence;
  researchId?: string | null;
}

export interface BusinessModelRecord {
  id: string;
  ownerId: string;
  workspaceId: string;
  name: string;
  modelType: BusinessModelType;
  description: string;
  revenueSources: string[];
  costStructure: string[];
  distribution: string | null;
  customerAcquisition: string | null;
  retention: string | null;
  operationalRequirements: string[];
  advantages: string[];
  scalabilityConstraints: string[];
  risks: string[];
  assumptions: string[];
  scenarios: string[];
  evidenceLevel: EvidenceLevel;
  researchId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateBusinessModelInput {
  name: string;
  modelType: BusinessModelType;
  description?: string;
  revenueSources?: string[];
  costStructure?: string[];
  distribution?: string | null;
  customerAcquisition?: string | null;
  retention?: string | null;
  operationalRequirements?: string[];
  advantages?: string[];
  scalabilityConstraints?: string[];
  risks?: string[];
  assumptions?: string[];
  scenarios?: string[];
  evidenceLevel?: EvidenceLevel;
  researchId?: string | null;
}

export interface OpportunityRecord {
  id: string;
  ownerId: string;
  workspaceId: string;
  title: string;
  description: string;
  opportunityType: OpportunityType;
  market: string | null;
  customer: string | null;
  competitiveContext: string | null;
  evidence: BusinessEvidenceItem[];
  difficulty: Difficulty;
  resources: string[];
  risks: string[];
  validationExperiment: string;
  confidence: BusinessConfidence;
  validationPriority: 'high' | 'medium' | 'low';
  status: OpportunityStatus;
  convertedPlanId: string | null;
  convertedMonitorId: string | null;
  researchId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateOpportunityInput {
  title: string;
  description: string;
  opportunityType: OpportunityType;
  market?: string | null;
  customer?: string | null;
  competitiveContext?: string | null;
  evidence?: BusinessEvidenceItem[];
  difficulty?: Difficulty;
  resources?: string[];
  risks?: string[];
  validationExperiment: string;
  confidence?: BusinessConfidence;
  researchId?: string | null;
}

export interface OpportunityConversion {
  opportunityId: string;
  status: OpportunityStatus;
  converted: boolean;
  planId: string | null;
  monitorId: string | null;
  detail: string;
  planningBlocked: string | null;
}

export interface GrowthMilestone {
  id: string;
  title: string;
  dueAt: string | null;
  status: MilestoneStatus;
  verified: boolean;
  verificationNote: string | null;
}

export interface GrowthPlanRecord {
  id: string;
  ownerId: string;
  workspaceId: string;
  title: string;
  objective: string;
  horizon: GrowthHorizon;
  status: GrowthPlanStatus;
  baseline: string[];
  targets: string[];
  initiatives: string[];
  milestones: GrowthMilestone[];
  dependencies: string[];
  resources: string[];
  risks: string[];
  measurementMethods: string[];
  reviewSchedule: string | null;
  reviewDueAt: string | null;
  planId: string | null;
  progress: number;
  verifiedResult: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateGrowthPlanInput {
  title: string;
  objective: string;
  horizon: GrowthHorizon;
  baseline?: string[];
  targets?: string[];
  initiatives?: string[];
  milestones?: Array<{
    title: string;
    dueAt?: string | null;
    status?: MilestoneStatus;
    verified?: boolean;
    verificationNote?: string | null;
  }>;
  dependencies?: string[];
  resources?: string[];
  risks?: string[];
  measurementMethods?: string[];
  reviewSchedule?: string | null;
  reviewDueAt?: string | null;
}

export interface UpdateGrowthPlanInput {
  title?: string;
  objective?: string;
  horizon?: GrowthHorizon;
  status?: GrowthPlanStatus;
  baseline?: string[];
  targets?: string[];
  initiatives?: string[];
  milestones?: CreateGrowthPlanInput['milestones'];
  dependencies?: string[];
  resources?: string[];
  risks?: string[];
  measurementMethods?: string[];
  reviewSchedule?: string | null;
  reviewDueAt?: string | null;
  planId?: string | null;
  verifiedResult?: string | null;
}

export interface MarketingExperimentRecord {
  id: string;
  ownerId: string;
  workspaceId: string;
  growthPlanId: string | null;
  title: string;
  hypothesis: string;
  targetAudience: string;
  channel: string;
  activity: string;
  resources: string[];
  successMetric: string;
  measurementPeriod: string;
  risks: string[];
  evidence: BusinessEvidenceItem[];
  status: ExperimentStatus;
  resultSummary: string | null;
  resultVerified: boolean;
  startedAt: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateMarketingExperimentInput {
  title: string;
  hypothesis: string;
  targetAudience: string;
  channel: string;
  activity: string;
  resources?: string[];
  successMetric: string;
  measurementPeriod: string;
  risks?: string[];
  evidence?: BusinessEvidenceItem[];
  growthPlanId?: string | null;
}

export interface UpdateMarketingExperimentInput {
  status?: ExperimentStatus;
  resultSummary?: string | null;
  resultVerified?: boolean;
}

export interface BusinessReportRecord {
  id: string;
  ownerId: string;
  workspaceId: string;
  reportType: ReportType;
  title: string;
  version: number;
  researchId: string | null;
  markdown: string;
  executiveSummary: string;
  findings: string[];
  evidence: BusinessEvidenceItem[];
  opportunities: string[];
  risks: string[];
  recommendations: string[];
  experiments: string[];
  unknowns: string[];
  citations: Array<{ title: string; url: string; publisher: string | null; retrievedAt: string }>;
  generatedAt: string;
  createdAt: string;
}

export interface GenerateReportInput {
  reportType: ReportType;
  title?: string;
  researchId?: string | null;
}

export interface BusinessMonitorRecord {
  id: string;
  ownerId: string;
  workspaceId: string;
  name: string;
  monitorType: MonitorType;
  target: string;
  objective: string;
  cadence: MonitorCadence;
  status: MonitorStatus;
  researchMonitorId: string | null;
  scheduleId: string | null;
  lastCheckedAt: string | null;
  lastChangeAt: string | null;
  errorDetail: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateBusinessMonitorInput {
  name: string;
  monitorType: MonitorType;
  target: string;
  objective?: string | null;
  cadence?: MonitorCadence;
}

export interface UpdateBusinessMonitorInput {
  name?: string;
  objective?: string | null;
  cadence?: MonitorCadence;
  status?: MonitorStatus;
}

export interface BusinessResearchStatusView {
  storageReady: boolean;
  providerId: string | null;
  configured: boolean;
  verified: boolean;
  available: boolean;
  detail: string;
}

export interface BusinessStatus {
  storage: { state: 'ready' | 'error'; detail: string };
  research: BusinessResearchStatusView;
  workspaces: number;
  marketResearch: number;
  competitors: number;
  opportunities: number;
  growthPlans: number;
  reports: number;
  activeMonitors: number;
  detail: string;
}

export interface ResearchLaunchResult {
  record: MarketResearchRecord;
  research: ResearchProjectRecord | null;
  limitation: string | null;
}

export interface CompetitorResearchLaunch {
  competitor: CompetitorRecord;
  research: ResearchProjectRecord | null;
  limitation: string | null;
}

export interface BusinessOverview {
  workspace: BusinessWorkspaceRecord | null;
  workspaces: BusinessWorkspaceRecord[];
  marketResearch: MarketResearchRecord[];
  competitors: CompetitorRecord[];
  customerResearch: CustomerResearchRecord[];
  businessModels: BusinessModelRecord[];
  opportunities: OpportunityRecord[];
  growthPlans: GrowthPlanRecord[];
  experiments: MarketingExperimentRecord[];
  reports: BusinessReportRecord[];
  monitors: BusinessMonitorRecord[];
  status: BusinessStatus;
}

export interface BusinessResearchPort {
  create(
    ownerId: string,
    input: { title?: string; objective: string; idempotencyKey?: string },
  ): Promise<ResearchProjectRecord>;
  start(ownerId: string, researchId: string): Promise<ResearchProjectRecord>;
  get(ownerId: string, researchId: string): Promise<ResearchDetail | null>;
  status(ownerId: string): Promise<ResearchStatusSummary>;
}

export interface BusinessMonitoringPort {
  create(ownerId: string, input: CreateResearchMonitorInput): Promise<ResearchMonitor>;
  pause(ownerId: string, monitorId: string): Promise<ResearchMonitor>;
  resume(ownerId: string, monitorId: string): Promise<ResearchMonitor>;
  remove(ownerId: string, monitorId: string): Promise<void>;
  run(
    ownerId: string,
    monitorId: string,
    options?: { trigger?: 'manual' | 'schedule'; jobId?: string | null },
  ): Promise<{ monitor: ResearchMonitor; research: ResearchDetail | null }>;
}

export interface BusinessPlanningPort {
  createPlan(
    ownerId: string,
    input: { request: string; idempotencyKey?: string | null },
  ): Promise<PlanningResult>;
  getPlan(ownerId: string, planId: string): Promise<PlanDetail | null>;
}

export interface BusinessRepository {
  createWorkspace(record: BusinessWorkspaceRecord): Promise<BusinessWorkspaceRecord>;
  updateWorkspace(
    ownerId: string,
    id: string,
    patch: Partial<BusinessWorkspaceRecord>,
  ): Promise<BusinessWorkspaceRecord>;
  getWorkspace(ownerId: string, id: string): Promise<BusinessWorkspaceRecord | null>;
  listWorkspaces(ownerId: string): Promise<BusinessWorkspaceRecord[]>;

  createMarketResearch(record: MarketResearchRecord): Promise<MarketResearchRecord>;
  updateMarketResearch(
    ownerId: string,
    id: string,
    patch: Partial<MarketResearchRecord>,
  ): Promise<MarketResearchRecord>;
  getMarketResearch(ownerId: string, id: string): Promise<MarketResearchRecord | null>;
  listMarketResearch(ownerId: string, workspaceId: string): Promise<MarketResearchRecord[]>;

  createCompetitor(record: CompetitorRecord): Promise<CompetitorRecord>;
  updateCompetitor(
    ownerId: string,
    id: string,
    patch: Partial<CompetitorRecord>,
  ): Promise<CompetitorRecord>;
  getCompetitor(ownerId: string, id: string): Promise<CompetitorRecord | null>;
  listCompetitors(ownerId: string, workspaceId: string): Promise<CompetitorRecord[]>;
  createObservation(
    record: CompetitorObservationRecord,
  ): Promise<{ record: CompetitorObservationRecord; created: boolean }>;
  listObservations(ownerId: string, competitorId: string): Promise<CompetitorObservationRecord[]>;

  createCustomerResearch(record: CustomerResearchRecord): Promise<CustomerResearchRecord>;
  listCustomerResearch(ownerId: string, workspaceId: string): Promise<CustomerResearchRecord[]>;

  createBusinessModel(record: BusinessModelRecord): Promise<BusinessModelRecord>;
  listBusinessModels(ownerId: string, workspaceId: string): Promise<BusinessModelRecord[]>;

  createOpportunity(record: OpportunityRecord): Promise<OpportunityRecord>;
  updateOpportunity(
    ownerId: string,
    id: string,
    patch: Partial<OpportunityRecord>,
  ): Promise<OpportunityRecord>;
  getOpportunity(ownerId: string, id: string): Promise<OpportunityRecord | null>;
  listOpportunities(ownerId: string, workspaceId: string): Promise<OpportunityRecord[]>;

  createGrowthPlan(record: GrowthPlanRecord): Promise<GrowthPlanRecord>;
  updateGrowthPlan(
    ownerId: string,
    id: string,
    patch: Partial<GrowthPlanRecord>,
  ): Promise<GrowthPlanRecord>;
  getGrowthPlan(ownerId: string, id: string): Promise<GrowthPlanRecord | null>;
  listGrowthPlans(ownerId: string, workspaceId: string): Promise<GrowthPlanRecord[]>;

  createExperiment(record: MarketingExperimentRecord): Promise<MarketingExperimentRecord>;
  updateExperiment(
    ownerId: string,
    id: string,
    patch: Partial<MarketingExperimentRecord>,
  ): Promise<MarketingExperimentRecord>;
  getExperiment(ownerId: string, id: string): Promise<MarketingExperimentRecord | null>;
  listExperiments(ownerId: string, workspaceId: string): Promise<MarketingExperimentRecord[]>;

  createReport(record: BusinessReportRecord): Promise<BusinessReportRecord>;
  getReport(ownerId: string, id: string): Promise<BusinessReportRecord | null>;
  listReports(ownerId: string, workspaceId: string): Promise<BusinessReportRecord[]>;
  nextReportVersion(ownerId: string, workspaceId: string, reportType: ReportType): Promise<number>;

  createMonitor(record: BusinessMonitorRecord): Promise<BusinessMonitorRecord>;
  updateMonitor(
    ownerId: string,
    id: string,
    patch: Partial<BusinessMonitorRecord>,
  ): Promise<BusinessMonitorRecord>;
  getMonitor(ownerId: string, id: string): Promise<BusinessMonitorRecord | null>;
  listMonitors(ownerId: string, workspaceId: string): Promise<BusinessMonitorRecord[]>;
  counts(ownerId: string): Promise<{
    workspaces: number;
    marketResearch: number;
    competitors: number;
    opportunities: number;
    growthPlans: number;
    reports: number;
    activeMonitors: number;
  }>;
}

export interface BusinessIntelligenceServiceOptions {
  repository?: BusinessRepository;
  research?: BusinessResearchPort;
  monitoring?: BusinessMonitoringPort;
  planning?: BusinessPlanningPort;
  now?: () => Date;
}
