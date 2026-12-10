import type { OperationPermission } from '@/lib/modules/business-operations';

export const GROWTH_OBJECTIVE_STATUSES = [
  'draft',
  'active',
  'paused',
  'achieved',
  'missed',
  'cancelled',
] as const;
export type GrowthObjectiveStatus = (typeof GROWTH_OBJECTIVE_STATUSES)[number];
export const GROWTH_CHANNELS = [
  'email',
  'organic_social',
  'search',
  'website',
  'product_announcement',
  'customer_education',
  'referral',
  'partnership',
  'event',
  'retention',
] as const;
export type GrowthChannel = (typeof GROWTH_CHANNELS)[number];
export const CAMPAIGN_STATUSES = [
  'draft',
  'ready_for_approval',
  'approved',
  'scheduled',
  'running',
  'paused',
  'completed',
  'failed',
  'cancelled',
] as const;
export type CampaignStatus = (typeof CAMPAIGN_STATUSES)[number];
export const CONTENT_KINDS = [
  'campaign_brief',
  'social_post',
  'email',
  'landing_page',
  'product_announcement',
  'article',
  'advertising_copy',
  'onboarding',
  'follow_up',
] as const;
export type ContentKind = (typeof CONTENT_KINDS)[number];
export const CONTENT_STATUSES = ['draft', 'approved', 'archived'] as const;
export type ContentStatus = (typeof CONTENT_STATUSES)[number];
export const LEAD_STATUSES = [
  'new',
  'qualified',
  'contacted',
  'converted',
  'disqualified',
  'suppressed',
] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];
export const CONSENT_STATUSES = ['unknown', 'granted', 'withdrawn', 'not_required'] as const;
export type ConsentStatus = (typeof CONSENT_STATUSES)[number];
export const METRIC_NAMES = [
  'impressions',
  'reach',
  'clicks',
  'website_visits',
  'leads',
  'qualified_leads',
  'conversions',
  'revenue',
  'cost',
] as const;
export type MetricName = (typeof METRIC_NAMES)[number];
export const METRIC_VERIFICATION_STATUSES = [
  'unverified',
  'manual',
  'provider_reported',
  'verified',
  'estimated',
] as const;
export type MetricVerificationStatus = (typeof METRIC_VERIFICATION_STATUSES)[number];
export const ATTRIBUTION_METHODS = [
  'none',
  'manual',
  'first_touch',
  'last_touch',
  'utm',
  'provider_reported',
] as const;
export type AttributionMethod = (typeof ATTRIBUTION_METHODS)[number];
export const EXPERIMENT_STATUSES = ['planned', 'running', 'completed', 'cancelled'] as const;
export type GrowthExperimentStatus = (typeof EXPERIMENT_STATUSES)[number];
export const SEGMENT_CRITERIA_FIELDS = [
  'kind',
  'status',
  'source',
  'company',
  'has_email',
  'has_phone',
  'lifecycle_stage',
  'product_interest',
  'preference',
] as const;
export type SegmentCriteriaField = (typeof SEGMENT_CRITERIA_FIELDS)[number];

export interface SegmentCriteria {
  field: SegmentCriteriaField;
  operator: 'equals' | 'contains' | 'exists';
  value?: string | boolean | null;
}

export interface GrowthObjectiveRecord {
  id: string;
  ownerId: string;
  organisationId: string;
  title: string;
  objective: string;
  metric: string;
  baselineValue: number | null;
  targetValue: number | null;
  unit: string;
  periodStart: string;
  periodEnd: string;
  status: GrowthObjectiveStatus;
  createdAt: string;
  updatedAt: string;
}
export interface CreateGrowthObjectiveInput {
  title: string;
  objective: string;
  metric: string;
  baselineValue?: number | null;
  targetValue?: number | null;
  unit?: string;
  periodStart: string;
  periodEnd: string;
}
export interface GrowthSegmentRecord {
  id: string;
  ownerId: string;
  organisationId: string;
  name: string;
  description: string;
  criteria: SegmentCriteria[];
  manualIncludeContactIds: string[];
  manualExcludeContactIds: string[];
  consentRequired: boolean;
  source: string;
  dataFreshness: string;
  createdAt: string;
  updatedAt: string;
}
export interface CreateGrowthSegmentInput {
  name: string;
  description?: string;
  criteria: SegmentCriteria[];
  manualIncludeContactIds?: string[];
  manualExcludeContactIds?: string[];
  consentRequired?: boolean;
  source?: string;
  dataFreshness?: string;
}
export interface GrowthSegmentMember {
  contactId: string;
  name: string;
  company: string | null;
  email: string | null;
  contactKind: string;
  source: string | null;
  consentStatus: ConsentStatus | 'unknown';
  included: boolean;
  reason: string;
  exclusionReason: string | null;
}
export interface GrowthCampaignRecord {
  id: string;
  ownerId: string;
  organisationId: string;
  objectiveId: string | null;
  segmentId: string | null;
  businessWorkspaceId: string | null;
  title: string;
  objective: string;
  valueProposition: string;
  channel: GrowthChannel;
  status: CampaignStatus;
  currentVersionId: string | null;
  budgetEstimateMinor: number | null;
  currency: string;
  plannedStartAt: string | null;
  plannedEndAt: string | null;
  successMetrics: string[];
  measurementSource: string;
  requiredApprovals: string[];
  approvedAt: string | null;
  createdAt: string;
  updatedAt: string;
}
export interface CreateCampaignInput {
  objectiveId?: string | null;
  segmentId?: string | null;
  businessWorkspaceId?: string | null;
  title: string;
  objective: string;
  valueProposition: string;
  channel: GrowthChannel;
  budgetEstimateMinor?: number | null;
  currency?: string;
  plannedStartAt?: string | null;
  plannedEndAt?: string | null;
  successMetrics?: string[];
  measurementSource?: string;
  requiredApprovals?: string[];
}
export interface CampaignVersionPayload {
  title: string;
  objective: string;
  valueProposition: string;
  channel: GrowthChannel;
  segmentId: string | null;
  budgetEstimateMinor: number | null;
  currency: string;
  plannedStartAt: string | null;
  plannedEndAt: string | null;
  successMetrics: string[];
  measurementSource: string;
  requiredApprovals: string[];
  contentAssetIds: string[];
}
export interface GrowthCampaignVersionRecord {
  id: string;
  ownerId: string;
  organisationId: string;
  campaignId: string;
  version: number;
  payload: CampaignVersionPayload;
  contentHash: string;
  createdBy: string;
  createdAt: string;
}
export interface ContentAssetRecord {
  id: string;
  ownerId: string;
  organisationId: string;
  campaignId: string | null;
  kind: ContentKind;
  title: string;
  body: string;
  sourceRefs: string[];
  brandVoice: string;
  status: ContentStatus;
  version: number;
  generatedBy: 'owner' | 'provider';
  providerModel: string | null;
  createdAt: string;
  updatedAt: string;
}
export interface ContentVersionRecord {
  id: string;
  ownerId: string;
  organisationId: string;
  contentAssetId: string;
  version: number;
  title: string;
  body: string;
  sourceRefs: string[];
  brandVoice: string;
  status: ContentStatus;
  generatedBy: 'owner' | 'provider';
  providerModel: string | null;
  createdAt: string;
}
export interface CreateContentInput {
  campaignId?: string | null;
  kind: ContentKind;
  title: string;
  body: string;
  sourceRefs?: string[];
  brandVoice?: string;
}
export interface GenerateContentInput extends CreateContentInput {
  brief: string;
}
export interface GrowthLeadRecord {
  id: string;
  ownerId: string;
  organisationId: string;
  campaignId: string | null;
  contactId: string;
  source: string;
  attributionMethod: AttributionMethod;
  status: LeadStatus;
  qualification: string;
  consentStatus: ConsentStatus;
  consentSource: string;
  suppressionReason: string | null;
  opportunityId: string | null;
  createdAt: string;
  updatedAt: string;
}
export interface CreateLeadInput {
  campaignId?: string | null;
  contactId?: string | null;
  name?: string;
  email?: string | null;
  phone?: string | null;
  company?: string | null;
  source?: string;
  attributionMethod?: AttributionMethod;
  qualification?: string;
  consentStatus?: ConsentStatus;
  consentSource?: string;
  followUpDueAt?: string | null;
}
export interface UpdateLeadInput {
  status?: LeadStatus;
  qualification?: string;
  consentStatus?: ConsentStatus;
  consentSource?: string;
  suppressionReason?: string | null;
  opportunityId?: string | null;
}
export interface GrowthExperimentRecord {
  id: string;
  ownerId: string;
  organisationId: string;
  campaignId: string | null;
  segmentId: string | null;
  title: string;
  hypothesis: string;
  intervention: string;
  controlMethod: string;
  primaryMetric: MetricName;
  secondaryMetrics: MetricName[];
  startAt: string | null;
  endAt: string | null;
  sampleSizeLimitations: string;
  status: GrowthExperimentStatus;
  result: string;
  decision: string;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}
export interface CreateExperimentInput {
  campaignId?: string | null;
  segmentId?: string | null;
  title: string;
  hypothesis: string;
  intervention: string;
  controlMethod?: string;
  primaryMetric: MetricName;
  secondaryMetrics?: MetricName[];
  startAt?: string | null;
  endAt?: string | null;
  sampleSizeLimitations?: string;
}
export interface GrowthExperimentObservationRecord {
  id: string;
  ownerId: string;
  organisationId: string;
  experimentId: string;
  metric: MetricName;
  value: number | null;
  unit: string;
  source: string;
  periodStart: string;
  periodEnd: string;
  collectedAt: string;
  verificationStatus: MetricVerificationStatus;
  note: string;
  createdAt: string;
}
export interface CreateObservationInput {
  metric: MetricName;
  value: number | null;
  unit: string;
  source: string;
  periodStart: string;
  periodEnd: string;
  verificationStatus?: MetricVerificationStatus;
  note?: string;
}
export interface GrowthMetricRecord {
  id: string;
  ownerId: string;
  organisationId: string;
  campaignId: string | null;
  experimentId: string | null;
  metric: MetricName;
  value: number | null;
  unit: string;
  source: string;
  periodStart: string;
  periodEnd: string;
  collectedAt: string;
  verificationStatus: MetricVerificationStatus;
  attributionMethod: AttributionMethod;
  note: string;
  createdAt: string;
}
export interface CreateMetricInput {
  campaignId?: string | null;
  experimentId?: string | null;
  metric: MetricName;
  value: number | null;
  unit: string;
  source: string;
  periodStart: string;
  periodEnd: string;
  collectedAt?: string;
  verificationStatus?: MetricVerificationStatus;
  attributionMethod?: AttributionMethod;
  note?: string;
}
export interface GrowthReportRecord {
  id: string;
  ownerId: string;
  organisationId: string;
  campaignId: string | null;
  reportType: 'campaign_performance' | 'growth_summary' | 'experiment_result';
  title: string;
  markdown: string;
  generatedAt: string;
  createdBy: string;
}
export const GROWTH_EXTERNAL_PROVIDERS = ['google_analytics_4', 'google_search_console'] as const;
export type GrowthExternalProvider = (typeof GROWTH_EXTERNAL_PROVIDERS)[number];
export const GROWTH_EXTERNAL_CONNECTION_STATUSES = [
  'connected',
  'permission_insufficient',
  'error',
  'revoked',
] as const;
export type GrowthExternalConnectionStatus = (typeof GROWTH_EXTERNAL_CONNECTION_STATUSES)[number];
export const GROWTH_EXTERNAL_SYNC_STATUSES = [
  'running',
  'completed',
  'partial',
  'failed',
  'cancelled',
] as const;
export type GrowthExternalSyncStatus = (typeof GROWTH_EXTERNAL_SYNC_STATUSES)[number];
export type GrowthExternalSyncMode = 'manual' | 'scheduled' | 'backfill';

export interface GrowthExternalConnectionRecord {
  id: string;
  ownerId: string;
  organisationId: string;
  provider: GrowthExternalProvider;
  accountRef: string;
  accountLabel: string;
  propertyRef: string;
  propertyLabel: string;
  status: GrowthExternalConnectionStatus;
  scopes: string[];
  lastVerifiedAt: string | null;
  lastSyncAt: string | null;
  lastSuccessAt: string | null;
  lastErrorCode: string | null;
  lastErrorDetail: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface GrowthExternalObservationRecord {
  id: string;
  ownerId: string;
  organisationId: string;
  connectionId: string;
  provider: GrowthExternalProvider;
  metric: string;
  value: number;
  unit: string;
  currency: string | null;
  dimensions: Record<string, string>;
  periodStart: string;
  periodEnd: string;
  observedAt: string;
  providerRef: string;
  verificationStatus: MetricVerificationStatus;
  sourceMetadata: Record<string, unknown>;
  dedupeKey: string;
  createdAt: string;
}

export interface GrowthExternalSyncRunRecord {
  id: string;
  ownerId: string;
  organisationId: string;
  connectionId: string;
  provider: GrowthExternalProvider;
  mode: GrowthExternalSyncMode;
  status: GrowthExternalSyncStatus;
  rangeStart: string;
  rangeEnd: string;
  recordsRead: number;
  recordsWritten: number;
  recordsDeduplicated: number;
  partial: boolean;
  errorCode: string | null;
  errorDetail: string | null;
  warnings: string[];
  startedAt: string;
  completedAt: string | null;
  createdAt: string;
}

export const GROWTH_EXTERNAL_SCHEDULE_STATES = [
  'active',
  'paused',
  'cancelled',
  'completed',
  'error',
  'missing',
] as const;
export type GrowthExternalScheduleState = (typeof GROWTH_EXTERNAL_SCHEDULE_STATES)[number];

export interface GrowthExternalScheduleSummary {
  scheduleId: string | null;
  state: GrowthExternalScheduleState;
  intervalMinutes: number | null;
  nextRunAt: string | null;
  lastRunAt: string | null;
  missedPolicy: string | null;
  lastErrorCode: string | null;
  lastErrorDetail: string | null;
  detail: string;
}

export const GROWTH_EXTERNAL_HEALTH_STATES = [
  'healthy',
  'stale',
  'unverified',
  'permission_required',
  'token_expired',
  'disconnected',
  'provider_error',
] as const;
export type GrowthExternalHealthState = (typeof GROWTH_EXTERNAL_HEALTH_STATES)[number];

export interface GrowthExternalConnectionHealth {
  state: GrowthExternalHealthState;
  detail: string;
  accountConnected: boolean;
  accountExpired: boolean;
  accountRevoked: boolean;
  missingScopes: string[];
  lastVerifiedAt: string | null;
  lastAttemptAt: string | null;
  lastSuccessAt: string | null;
  freshnessDays: number | null;
}

export const GROWTH_BACKFILL_STATUSES = [
  'queued',
  'running',
  'paused',
  'completed',
  'partial',
  'failed',
  'cancelled',
] as const;
export type GrowthBackfillStatus = (typeof GROWTH_BACKFILL_STATUSES)[number];

export interface GrowthExternalBackfillRecord {
  id: string;
  ownerId: string;
  organisationId: string;
  connectionId: string;
  provider: GrowthExternalProvider;
  requestedStart: string;
  requestedEnd: string;
  cursorDate: string;
  chunkDays: number;
  status: GrowthBackfillStatus;
  totalDays: number;
  completedDays: number;
  recordsRead: number;
  recordsWritten: number;
  recordsDeduplicated: number;
  partial: boolean;
  errorCode: string | null;
  errorDetail: string | null;
  warnings: string[];
  createdAt: string;
  updatedAt: string;
  startedAt: string | null;
  completedAt: string | null;
}

export const GROWTH_FINDING_STATUSES = ['open', 'dismissed', 'converted'] as const;
export type GrowthFindingStatus = (typeof GROWTH_FINDING_STATUSES)[number];
export const GROWTH_FINDING_CONFIDENCE = ['possible', 'likely', 'strong'] as const;
export type GrowthFindingConfidence = (typeof GROWTH_FINDING_CONFIDENCE)[number];

export interface GrowthFindingRecord {
  id: string;
  ownerId: string;
  organisationId: string;
  connectionId: string;
  provider: GrowthExternalProvider;
  section: string;
  metric: string;
  dimensions: Record<string, string>;
  currentStart: string;
  currentEnd: string;
  previousStart: string;
  previousEnd: string;
  currentValue: number;
  previousValue: number;
  changeAbsolute: number;
  changePercent: number | null;
  calculation: string;
  evidenceQuality: 'provider_reported';
  confidence: GrowthFindingConfidence;
  limitations: string[];
  evidence: Record<string, unknown>;
  dedupeKey: string;
  status: GrowthFindingStatus;
  createdAt: string;
  updatedAt: string;
}

export const GROWTH_RECOMMENDATION_ACTIONS = [
  'research_request',
  'business_opportunity',
  'growth_experiment',
  'landing_page_task',
  'content_brief',
  'seo_task',
  'campaign_review',
  'operational_report',
] as const;
export type GrowthRecommendationAction = (typeof GROWTH_RECOMMENDATION_ACTIONS)[number];
export const GROWTH_RECOMMENDATION_STATUSES = ['proposed', 'converted', 'dismissed'] as const;
export type GrowthRecommendationStatus = (typeof GROWTH_RECOMMENDATION_STATUSES)[number];

export interface GrowthFindingRecommendationRecord {
  id: string;
  ownerId: string;
  organisationId: string;
  findingId: string;
  actionType: GrowthRecommendationAction;
  title: string;
  recommendation: string;
  evidence: string[];
  uncertainty: string;
  status: GrowthRecommendationStatus;
  convertedRefType: string | null;
  convertedRefId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface GrowthExternalSourceSummary {
  connection: GrowthExternalConnectionRecord;
  state: 'verified' | 'stale' | 'error' | 'disconnected' | 'unverified';
  freshnessDays: number | null;
  lastRun: GrowthExternalSyncRunRecord | null;
  detail: string;
  limitations: string[];
  health: GrowthExternalConnectionHealth;
  schedule: GrowthExternalScheduleSummary | null;
  backfill: GrowthExternalBackfillRecord | null;
}

export interface GrowthExternalMetricSummary {
  provider: GrowthExternalProvider;
  section: string;
  metric: string;
  value: number | null;
  unit: string;
  currency: string | null;
  sampleCount: number;
  aggregation: 'sum' | 'average' | 'ratio';
  periodStart: string | null;
  periodEnd: string | null;
  verification: MetricVerificationStatus | 'mixed';
  detail: string;
}

export interface GrowthExternalAnalytics {
  sources: GrowthExternalSourceSummary[];
  metrics: GrowthExternalMetricSummary[];
  limitations: string[];
}

export interface GrowthMetricSummary {
  metric: MetricName;
  value: number | null;
  unit: string;
  sampleCount: number;
  verification: MetricVerificationStatus | 'mixed' | 'missing';
  sources: string[];
  periodStart: string | null;
  periodEnd: string | null;
  attributionMethods: AttributionMethod[];
  detail: string;
}
export interface GrowthAnalytics {
  campaignId: string | null;
  generatedAt: string;
  metrics: GrowthMetricSummary[];
  derived: {
    conversionRate: number | null;
    costPerLead: number | null;
    customerAcquisitionCost: number | null;
    returnOnAdSpend: number | null;
    detail: string;
  };
  provenance: GrowthMetricRecord[];
  external: GrowthExternalAnalytics;
  limitations: string[];
}
export interface GrowthRecommendation {
  title: string;
  recommendation: string;
  evidence: string[];
  uncertainty: string;
  source: 'business-intelligence' | 'growth-data';
}
export interface GrowthIntelligence {
  workspaceId: string | null;
  recommendations: GrowthRecommendation[];
  opportunities: Array<{ id: string; title: string; confidence: string; evidenceCount: number }>;
  limitations: string[];
}
export interface GrowthCapabilityView {
  internalExecutionAvailable: boolean;
  jobWorker: string;
  externalChannels: Array<{
    channel: GrowthChannel;
    state: 'unavailable' | 'configured_unverified';
    detail: string;
  }>;
  contentGeneration: { state: string; available: boolean; detail: string };
}
export interface GrowthOverview {
  organisations: Array<{ id: string; name: string; currency: string }>;
  objectives: GrowthObjectiveRecord[];
  segments: GrowthSegmentRecord[];
  campaigns: GrowthCampaignRecord[];
  content: ContentAssetRecord[];
  leads: GrowthLeadRecord[];
  experiments: GrowthExperimentRecord[];
  metrics: GrowthMetricRecord[];
  reports: GrowthReportRecord[];
  executions: Array<{
    id: string;
    objective: string;
    status: string;
    sourceType: string | null;
    sourceId: string | null;
    createdAt: string;
  }>;
  externalSources: GrowthExternalSourceSummary[];
  externalSyncRuns: GrowthExternalSyncRunRecord[];
  capabilities: GrowthCapabilityView;
  status: {
    storage: { state: 'ready' | 'error'; detail: string };
    campaigns: number;
    activeCampaigns: number;
    leads: number;
    convertedLeads: number;
    verifiedMetrics: number;
  };
}
export interface GrowthOperationsRepository {
  describe(ownerId: string): Promise<{ state: 'ready' | 'error'; detail: string }>;
  createObjective(ownerId: string, record: GrowthObjectiveRecord): Promise<GrowthObjectiveRecord>;
  updateObjective(
    ownerId: string,
    id: string,
    patch: Partial<GrowthObjectiveRecord>,
  ): Promise<GrowthObjectiveRecord | null>;
  getObjective(ownerId: string, id: string): Promise<GrowthObjectiveRecord | null>;
  listObjectives(ownerId: string, organisationId: string): Promise<GrowthObjectiveRecord[]>;
  createSegment(ownerId: string, record: GrowthSegmentRecord): Promise<GrowthSegmentRecord>;
  updateSegment(
    ownerId: string,
    id: string,
    patch: Partial<GrowthSegmentRecord>,
  ): Promise<GrowthSegmentRecord | null>;
  getSegment(ownerId: string, id: string): Promise<GrowthSegmentRecord | null>;
  listSegments(ownerId: string, organisationId: string): Promise<GrowthSegmentRecord[]>;
  createCampaign(ownerId: string, record: GrowthCampaignRecord): Promise<GrowthCampaignRecord>;
  updateCampaign(
    ownerId: string,
    id: string,
    patch: Partial<GrowthCampaignRecord>,
  ): Promise<GrowthCampaignRecord | null>;
  getCampaign(ownerId: string, id: string): Promise<GrowthCampaignRecord | null>;
  listCampaigns(ownerId: string, organisationId: string): Promise<GrowthCampaignRecord[]>;
  createCampaignVersion(
    ownerId: string,
    record: GrowthCampaignVersionRecord,
  ): Promise<GrowthCampaignVersionRecord>;
  listCampaignVersions(ownerId: string, campaignId: string): Promise<GrowthCampaignVersionRecord[]>;
  createContent(ownerId: string, record: ContentAssetRecord): Promise<ContentAssetRecord>;
  updateContent(
    ownerId: string,
    id: string,
    patch: Partial<ContentAssetRecord>,
  ): Promise<ContentAssetRecord | null>;
  getContent(ownerId: string, id: string): Promise<ContentAssetRecord | null>;
  listContent(ownerId: string, organisationId: string): Promise<ContentAssetRecord[]>;
  createContentVersion(
    ownerId: string,
    record: ContentVersionRecord,
  ): Promise<ContentVersionRecord>;
  listContentVersions(ownerId: string, contentAssetId: string): Promise<ContentVersionRecord[]>;
  createLead(ownerId: string, record: GrowthLeadRecord): Promise<GrowthLeadRecord>;
  updateLead(
    ownerId: string,
    id: string,
    patch: Partial<GrowthLeadRecord>,
  ): Promise<GrowthLeadRecord | null>;
  getLead(ownerId: string, id: string): Promise<GrowthLeadRecord | null>;
  listLeads(ownerId: string, organisationId: string): Promise<GrowthLeadRecord[]>;
  findLeadByContact(
    ownerId: string,
    organisationId: string,
    contactId: string,
    campaignId: string | null,
  ): Promise<GrowthLeadRecord | null>;
  createExperiment(
    ownerId: string,
    record: GrowthExperimentRecord,
  ): Promise<GrowthExperimentRecord>;
  updateExperiment(
    ownerId: string,
    id: string,
    patch: Partial<GrowthExperimentRecord>,
  ): Promise<GrowthExperimentRecord | null>;
  getExperiment(ownerId: string, id: string): Promise<GrowthExperimentRecord | null>;
  listExperiments(ownerId: string, organisationId: string): Promise<GrowthExperimentRecord[]>;
  createObservation(
    ownerId: string,
    record: GrowthExperimentObservationRecord,
  ): Promise<GrowthExperimentObservationRecord>;
  listObservations(
    ownerId: string,
    experimentId: string,
  ): Promise<GrowthExperimentObservationRecord[]>;
  createMetric(ownerId: string, record: GrowthMetricRecord): Promise<GrowthMetricRecord>;
  listMetrics(
    ownerId: string,
    organisationId: string,
    campaignId?: string | null,
  ): Promise<GrowthMetricRecord[]>;
  createReport(ownerId: string, record: GrowthReportRecord): Promise<GrowthReportRecord>;
  listReports(ownerId: string, organisationId: string): Promise<GrowthReportRecord[]>;
  createExternalConnection(
    ownerId: string,
    record: GrowthExternalConnectionRecord,
  ): Promise<GrowthExternalConnectionRecord>;
  updateExternalConnection(
    ownerId: string,
    id: string,
    patch: Partial<GrowthExternalConnectionRecord>,
  ): Promise<GrowthExternalConnectionRecord | null>;
  getExternalConnection(
    ownerId: string,
    id: string,
  ): Promise<GrowthExternalConnectionRecord | null>;
  findExternalConnection(
    ownerId: string,
    organisationId: string,
    provider: GrowthExternalProvider,
    propertyRef: string,
  ): Promise<GrowthExternalConnectionRecord | null>;
  listExternalConnections(
    ownerId: string,
    organisationId: string,
  ): Promise<GrowthExternalConnectionRecord[]>;
  insertExternalObservation(
    ownerId: string,
    record: GrowthExternalObservationRecord,
  ): Promise<boolean>;
  listExternalObservations(
    ownerId: string,
    organisationId: string,
    connectionId?: string | null,
  ): Promise<GrowthExternalObservationRecord[]>;
  createExternalSyncRun(
    ownerId: string,
    record: GrowthExternalSyncRunRecord,
  ): Promise<GrowthExternalSyncRunRecord>;
  updateExternalSyncRun(
    ownerId: string,
    id: string,
    patch: Partial<GrowthExternalSyncRunRecord>,
  ): Promise<GrowthExternalSyncRunRecord | null>;
  listExternalSyncRuns(
    ownerId: string,
    organisationId: string,
    connectionId?: string | null,
    limit?: number,
  ): Promise<GrowthExternalSyncRunRecord[]>;
  latestExternalSyncRun(
    ownerId: string,
    connectionId: string,
  ): Promise<GrowthExternalSyncRunRecord | null>;
  createExternalBackfill(
    ownerId: string,
    record: GrowthExternalBackfillRecord,
  ): Promise<GrowthExternalBackfillRecord>;
  updateExternalBackfill(
    ownerId: string,
    id: string,
    patch: Partial<GrowthExternalBackfillRecord>,
  ): Promise<GrowthExternalBackfillRecord | null>;
  getExternalBackfill(ownerId: string, id: string): Promise<GrowthExternalBackfillRecord | null>;
  listExternalBackfills(
    ownerId: string,
    organisationId: string,
    connectionId?: string | null,
  ): Promise<GrowthExternalBackfillRecord[]>;
  createGrowthFinding(
    ownerId: string,
    record: GrowthFindingRecord,
  ): Promise<GrowthFindingRecord | null>;
  listGrowthFindings(
    ownerId: string,
    organisationId: string,
    connectionId?: string | null,
  ): Promise<GrowthFindingRecord[]>;
  getGrowthFinding(ownerId: string, id: string): Promise<GrowthFindingRecord | null>;
  updateGrowthFinding(
    ownerId: string,
    id: string,
    patch: Partial<GrowthFindingRecord>,
  ): Promise<GrowthFindingRecord | null>;
  createGrowthRecommendation(
    ownerId: string,
    record: GrowthFindingRecommendationRecord,
  ): Promise<GrowthFindingRecommendationRecord>;
  getGrowthRecommendation(
    ownerId: string,
    id: string,
  ): Promise<GrowthFindingRecommendationRecord | null>;
  listGrowthRecommendations(
    ownerId: string,
    organisationId: string,
    findingId?: string | null,
  ): Promise<GrowthFindingRecommendationRecord[]>;
  updateGrowthRecommendation(
    ownerId: string,
    id: string,
    patch: Partial<GrowthFindingRecommendationRecord>,
  ): Promise<GrowthFindingRecommendationRecord | null>;
}
export interface GrowthPermissionPort {
  assertPermission(
    ownerId: string,
    organisationId: string,
    departmentId: string | null,
    permission: OperationPermission,
  ): Promise<void>;
}
