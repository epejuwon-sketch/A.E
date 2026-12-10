/* eslint-disable @typescript-eslint/require-await -- node:sqlite is synchronous; the contract stays Promise-based. */
import type { DatabaseSync } from 'node:sqlite';
import { getDatabase } from '@/lib/db';
import type {
  AttributionMethod,
  CampaignStatus,
  CampaignVersionPayload,
  ConsentStatus,
  ContentAssetRecord,
  ContentKind,
  ContentStatus,
  ContentVersionRecord,
  GrowthCampaignRecord,
  GrowthCampaignVersionRecord,
  GrowthExperimentObservationRecord,
  GrowthExperimentRecord,
  GrowthExperimentStatus,
  GrowthExternalBackfillRecord,
  GrowthExternalConnectionRecord,
  GrowthExternalObservationRecord,
  GrowthExternalProvider,
  GrowthExternalSyncRunRecord,
  GrowthFindingRecommendationRecord,
  GrowthFindingRecord,
  GrowthLeadRecord,
  GrowthMetricRecord,
  GrowthObjectiveRecord,
  GrowthObjectiveStatus,
  GrowthOperationsRepository,
  GrowthReportRecord,
  GrowthSegmentRecord,
  LeadStatus,
  MetricName,
  MetricVerificationStatus,
  SegmentCriteria,
} from './types';

type Row = Record<string, unknown>;
const text = (v: unknown): string | null => (typeof v === 'string' ? v : null);
const req = (v: unknown): string => (typeof v === 'string' ? v : '');
const num = (v: unknown): number => (typeof v === 'number' ? v : Number(v ?? 0));
const nnum = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));
const bool = (v: unknown): boolean => num(v) === 1;
const json = (v: unknown): string => JSON.stringify(v ?? null);
function parsed(v: unknown): unknown {
  if (typeof v !== 'string') return null;
  try {
    return JSON.parse(v);
  } catch {
    return null;
  }
}
function strings(v: unknown): string[] {
  const r = parsed(v);
  return Array.isArray(r) ? r.filter((e): e is string => typeof e === 'string') : [];
}
function criteria(v: unknown): SegmentCriteria[] {
  const r = parsed(v);
  return Array.isArray(r) ? (r as SegmentCriteria[]) : [];
}
function object<T>(v: unknown, fallback: T): T {
  const r = parsed(v);
  return r && typeof r === 'object' ? (r as T) : fallback;
}

const objective = (r: Row): GrowthObjectiveRecord => ({
  id: req(r.id),
  ownerId: req(r.owner_id),
  organisationId: req(r.organisation_id),
  title: req(r.title),
  objective: req(r.objective),
  metric: req(r.metric),
  baselineValue: nnum(r.baseline_value),
  targetValue: nnum(r.target_value),
  unit: req(r.unit),
  periodStart: req(r.period_start),
  periodEnd: req(r.period_end),
  status: req(r.status) as GrowthObjectiveStatus,
  createdAt: req(r.created_at),
  updatedAt: req(r.updated_at),
});
const segment = (r: Row): GrowthSegmentRecord => ({
  id: req(r.id),
  ownerId: req(r.owner_id),
  organisationId: req(r.organisation_id),
  name: req(r.name),
  description: req(r.description),
  criteria: criteria(r.criteria_json),
  manualIncludeContactIds: strings(r.manual_include_json),
  manualExcludeContactIds: strings(r.manual_exclude_json),
  consentRequired: bool(r.consent_required),
  source: req(r.source),
  dataFreshness: req(r.data_freshness),
  createdAt: req(r.created_at),
  updatedAt: req(r.updated_at),
});
const campaign = (r: Row): GrowthCampaignRecord => ({
  id: req(r.id),
  ownerId: req(r.owner_id),
  organisationId: req(r.organisation_id),
  objectiveId: text(r.objective_id),
  segmentId: text(r.segment_id),
  businessWorkspaceId: text(r.business_workspace_id),
  title: req(r.title),
  objective: req(r.objective),
  valueProposition: req(r.value_proposition),
  channel: req(r.channel) as GrowthCampaignRecord['channel'],
  status: req(r.status) as CampaignStatus,
  currentVersionId: text(r.current_version_id),
  budgetEstimateMinor: nnum(r.budget_estimate_minor),
  currency: req(r.currency),
  plannedStartAt: text(r.planned_start_at),
  plannedEndAt: text(r.planned_end_at),
  successMetrics: strings(r.success_metrics_json),
  measurementSource: req(r.measurement_source),
  requiredApprovals: strings(r.required_approvals_json),
  approvedAt: text(r.approved_at),
  createdAt: req(r.created_at),
  updatedAt: req(r.updated_at),
});
const campaignVersion = (r: Row): GrowthCampaignVersionRecord => ({
  id: req(r.id),
  ownerId: req(r.owner_id),
  organisationId: req(r.organisation_id),
  campaignId: req(r.campaign_id),
  version: num(r.version),
  payload: object<CampaignVersionPayload>(r.payload_json, {
    title: '',
    objective: '',
    valueProposition: '',
    channel: 'email',
    segmentId: null,
    budgetEstimateMinor: null,
    currency: 'NGN',
    plannedStartAt: null,
    plannedEndAt: null,
    successMetrics: [],
    measurementSource: '',
    requiredApprovals: [],
    contentAssetIds: [],
  }),
  contentHash: req(r.content_hash),
  createdBy: req(r.created_by),
  createdAt: req(r.created_at),
});
const content = (r: Row): ContentAssetRecord => ({
  id: req(r.id),
  ownerId: req(r.owner_id),
  organisationId: req(r.organisation_id),
  campaignId: text(r.campaign_id),
  kind: req(r.kind) as ContentKind,
  title: req(r.title),
  body: req(r.body),
  sourceRefs: strings(r.source_refs_json),
  brandVoice: req(r.brand_voice),
  status: req(r.status) as ContentStatus,
  version: num(r.version),
  generatedBy: req(r.generated_by) as 'owner' | 'provider',
  providerModel: text(r.provider_model),
  createdAt: req(r.created_at),
  updatedAt: req(r.updated_at),
});
const contentVersion = (r: Row): ContentVersionRecord => ({
  id: req(r.id),
  ownerId: req(r.owner_id),
  organisationId: req(r.organisation_id),
  contentAssetId: req(r.content_asset_id),
  version: num(r.version),
  title: req(r.title),
  body: req(r.body),
  sourceRefs: strings(r.source_refs_json),
  brandVoice: req(r.brand_voice),
  status: req(r.status) as ContentStatus,
  generatedBy: req(r.generated_by) as 'owner' | 'provider',
  providerModel: text(r.provider_model),
  createdAt: req(r.created_at),
});
const lead = (r: Row): GrowthLeadRecord => ({
  id: req(r.id),
  ownerId: req(r.owner_id),
  organisationId: req(r.organisation_id),
  campaignId: text(r.campaign_id),
  contactId: req(r.contact_id),
  source: req(r.source),
  attributionMethod: req(r.attribution_method) as AttributionMethod,
  status: req(r.status) as LeadStatus,
  qualification: req(r.qualification),
  consentStatus: req(r.consent_status) as ConsentStatus,
  consentSource: req(r.consent_source),
  suppressionReason: text(r.suppression_reason),
  opportunityId: text(r.opportunity_id),
  createdAt: req(r.created_at),
  updatedAt: req(r.updated_at),
});
const experiment = (r: Row): GrowthExperimentRecord => ({
  id: req(r.id),
  ownerId: req(r.owner_id),
  organisationId: req(r.organisation_id),
  campaignId: text(r.campaign_id),
  segmentId: text(r.segment_id),
  title: req(r.title),
  hypothesis: req(r.hypothesis),
  intervention: req(r.intervention),
  controlMethod: req(r.control_method),
  primaryMetric: req(r.primary_metric) as MetricName,
  secondaryMetrics: strings(r.secondary_metrics_json) as MetricName[],
  startAt: text(r.start_at),
  endAt: text(r.end_at),
  sampleSizeLimitations: req(r.sample_size_limitations),
  status: req(r.status) as GrowthExperimentStatus,
  result: req(r.result),
  decision: req(r.decision),
  completedAt: text(r.completed_at),
  createdAt: req(r.created_at),
  updatedAt: req(r.updated_at),
});
const observation = (r: Row): GrowthExperimentObservationRecord => ({
  id: req(r.id),
  ownerId: req(r.owner_id),
  organisationId: req(r.organisation_id),
  experimentId: req(r.experiment_id),
  metric: req(r.metric) as MetricName,
  value: nnum(r.value),
  unit: req(r.unit),
  source: req(r.source),
  periodStart: req(r.period_start),
  periodEnd: req(r.period_end),
  collectedAt: req(r.collected_at),
  verificationStatus: req(r.verification_status) as MetricVerificationStatus,
  note: req(r.note),
  createdAt: req(r.created_at),
});
const metric = (r: Row): GrowthMetricRecord => ({
  id: req(r.id),
  ownerId: req(r.owner_id),
  organisationId: req(r.organisation_id),
  campaignId: text(r.campaign_id),
  experimentId: text(r.experiment_id),
  metric: req(r.metric) as MetricName,
  value: nnum(r.value),
  unit: req(r.unit),
  source: req(r.source),
  periodStart: req(r.period_start),
  periodEnd: req(r.period_end),
  collectedAt: req(r.collected_at),
  verificationStatus: req(r.verification_status) as MetricVerificationStatus,
  attributionMethod: req(r.attribution_method) as AttributionMethod,
  note: req(r.note),
  createdAt: req(r.created_at),
});
const report = (r: Row): GrowthReportRecord => ({
  id: req(r.id),
  ownerId: req(r.owner_id),
  organisationId: req(r.organisation_id),
  campaignId: text(r.campaign_id),
  reportType: req(r.report_type) as GrowthReportRecord['reportType'],
  title: req(r.title),
  markdown: req(r.markdown),
  generatedAt: req(r.generated_at),
  createdBy: req(r.created_by),
});
const externalConnection = (r: Row): GrowthExternalConnectionRecord => ({
  id: req(r.id),
  ownerId: req(r.owner_id),
  organisationId: req(r.organisation_id),
  provider: req(r.provider) as GrowthExternalProvider,
  accountRef: req(r.account_ref),
  accountLabel: req(r.account_label),
  propertyRef: req(r.property_ref),
  propertyLabel: req(r.property_label),
  status: req(r.status) as GrowthExternalConnectionRecord['status'],
  scopes: strings(r.scopes_json),
  lastVerifiedAt: text(r.last_verified_at),
  lastSyncAt: text(r.last_sync_at),
  lastSuccessAt: text(r.last_success_at),
  lastErrorCode: text(r.last_error_code),
  lastErrorDetail: text(r.last_error_detail),
  createdAt: req(r.created_at),
  updatedAt: req(r.updated_at),
});
const externalObservation = (r: Row): GrowthExternalObservationRecord => ({
  id: req(r.id),
  ownerId: req(r.owner_id),
  organisationId: req(r.organisation_id),
  connectionId: req(r.connection_id),
  provider: req(r.provider) as GrowthExternalProvider,
  metric: req(r.metric),
  value: num(r.value),
  unit: req(r.unit),
  currency: text(r.currency),
  dimensions: object<Record<string, string>>(r.dimensions_json, {}),
  periodStart: req(r.period_start),
  periodEnd: req(r.period_end),
  observedAt: req(r.observed_at),
  providerRef: req(r.provider_ref),
  verificationStatus: req(r.verification_status) as MetricVerificationStatus,
  sourceMetadata: object<Record<string, unknown>>(r.source_metadata_json, {}),
  dedupeKey: req(r.dedupe_key),
  createdAt: req(r.created_at),
});
const externalSyncRun = (r: Row): GrowthExternalSyncRunRecord => ({
  id: req(r.id),
  ownerId: req(r.owner_id),
  organisationId: req(r.organisation_id),
  connectionId: req(r.connection_id),
  provider: req(r.provider) as GrowthExternalProvider,
  mode: req(r.mode) as GrowthExternalSyncRunRecord['mode'],
  status: req(r.status) as GrowthExternalSyncRunRecord['status'],
  rangeStart: req(r.range_start),
  rangeEnd: req(r.range_end),
  recordsRead: num(r.records_read),
  recordsWritten: num(r.records_written),
  recordsDeduplicated: num(r.records_deduplicated),
  partial: bool(r.partial),
  errorCode: text(r.error_code),
  errorDetail: text(r.error_detail),
  warnings: strings(r.warnings_json),
  startedAt: req(r.started_at),
  completedAt: text(r.completed_at),
  createdAt: req(r.created_at),
});

const externalBackfill = (r: Row): GrowthExternalBackfillRecord => ({
  id: req(r.id),
  ownerId: req(r.owner_id),
  organisationId: req(r.organisation_id),
  connectionId: req(r.connection_id),
  provider: req(r.provider) as GrowthExternalProvider,
  requestedStart: req(r.requested_start),
  requestedEnd: req(r.requested_end),
  cursorDate: req(r.cursor_date),
  chunkDays: num(r.chunk_days),
  status: req(r.status) as GrowthExternalBackfillRecord['status'],
  totalDays: num(r.total_days),
  completedDays: num(r.completed_days),
  recordsRead: num(r.records_read),
  recordsWritten: num(r.records_written),
  recordsDeduplicated: num(r.records_deduplicated),
  partial: bool(r.partial),
  errorCode: text(r.error_code),
  errorDetail: text(r.error_detail),
  warnings: strings(r.warnings_json),
  createdAt: req(r.created_at),
  updatedAt: req(r.updated_at),
  startedAt: text(r.started_at),
  completedAt: text(r.completed_at),
});
const growthFinding = (r: Row): GrowthFindingRecord => ({
  id: req(r.id),
  ownerId: req(r.owner_id),
  organisationId: req(r.organisation_id),
  connectionId: req(r.connection_id),
  provider: req(r.provider) as GrowthExternalProvider,
  section: req(r.section),
  metric: req(r.metric),
  dimensions: object<Record<string, string>>(r.dimensions_json, {}),
  currentStart: req(r.current_start),
  currentEnd: req(r.current_end),
  previousStart: req(r.previous_start),
  previousEnd: req(r.previous_end),
  currentValue: num(r.current_value),
  previousValue: num(r.previous_value),
  changeAbsolute: num(r.change_absolute),
  changePercent: nnum(r.change_percent),
  calculation: req(r.calculation),
  evidenceQuality: 'provider_reported',
  confidence: req(r.confidence) as GrowthFindingRecord['confidence'],
  limitations: strings(r.limitations_json),
  evidence: object<Record<string, unknown>>(r.evidence_json, {}),
  dedupeKey: req(r.dedupe_key),
  status: req(r.status) as GrowthFindingRecord['status'],
  createdAt: req(r.created_at),
  updatedAt: req(r.updated_at),
});
const growthRecommendation = (r: Row): GrowthFindingRecommendationRecord => ({
  id: req(r.id),
  ownerId: req(r.owner_id),
  organisationId: req(r.organisation_id),
  findingId: req(r.finding_id),
  actionType: req(r.action_type) as GrowthFindingRecommendationRecord['actionType'],
  title: req(r.title),
  recommendation: req(r.recommendation),
  evidence: strings(r.evidence_json),
  uncertainty: req(r.uncertainty),
  status: req(r.status) as GrowthFindingRecommendationRecord['status'],
  convertedRefType: text(r.converted_ref_type),
  convertedRefId: text(r.converted_ref_id),
  createdAt: req(r.created_at),
  updatedAt: req(r.updated_at),
});

export interface GrowthOperationsRepositoryOptions {
  db?: DatabaseSync;
  now?: () => string;
}

export function createGrowthOperationsRepository(
  options: GrowthOperationsRepositoryOptions = {},
): GrowthOperationsRepository {
  const db = options.db ?? getDatabase();
  const now = options.now ?? (() => new Date().toISOString());
  const one = (sql: string, params: unknown[]): Row | null =>
    (db.prepare(sql).get(...(params as never[])) as Row | undefined) ?? null;
  const all = (sql: string, params: unknown[]): Row[] =>
    db.prepare(sql).all(...(params as never[]));
  function updateRow(
    table: string,
    ownerId: string,
    id: string,
    patch: Record<string, unknown>,
    map: Record<string, string>,
  ): void {
    const entries = Object.entries(patch).filter(
      ([key, value]) => value !== undefined && map[key] !== undefined,
    );
    if (entries.length === 0) return;
    db.prepare(
      `UPDATE ${table} SET ${entries.map(([key]) => `${map[key]} = ?`).join(', ')}, updated_at = ? WHERE owner_id = ? AND id = ?`,
    ).run(...(entries.map(([, value]) => value) as never[]), now(), ownerId, id);
  }

  return {
    async describe(ownerId) {
      try {
        one('SELECT 1 FROM growth_objectives WHERE owner_id = ? LIMIT 1', [ownerId]);
        return { state: 'ready', detail: 'Growth operations storage is ready.' };
      } catch (error) {
        return {
          state: 'error',
          detail: error instanceof Error ? error.message : 'Growth operations storage failed.',
        };
      }
    },
    async createObjective(ownerId, record) {
      db.prepare(
        'INSERT INTO growth_objectives (id, owner_id, organisation_id, title, objective, metric, baseline_value, target_value, unit, period_start, period_end, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      ).run(
        record.id,
        ownerId,
        record.organisationId,
        record.title,
        record.objective,
        record.metric,
        record.baselineValue,
        record.targetValue,
        record.unit,
        record.periodStart,
        record.periodEnd,
        record.status,
        record.createdAt,
        record.updatedAt,
      );
      return (await this.getObjective(ownerId, record.id))!;
    },
    async updateObjective(ownerId, id, patch) {
      updateRow('growth_objectives', ownerId, id, patch, {
        title: 'title',
        objective: 'objective',
        metric: 'metric',
        baselineValue: 'baseline_value',
        targetValue: 'target_value',
        unit: 'unit',
        periodStart: 'period_start',
        periodEnd: 'period_end',
        status: 'status',
      });
      return this.getObjective(ownerId, id);
    },
    async getObjective(ownerId, id) {
      const row = one('SELECT * FROM growth_objectives WHERE owner_id = ? AND id = ?', [
        ownerId,
        id,
      ]);
      return row ? objective(row) : null;
    },
    async listObjectives(ownerId, organisationId) {
      return all(
        'SELECT * FROM growth_objectives WHERE owner_id = ? AND organisation_id = ? ORDER BY created_at DESC',
        [ownerId, organisationId],
      ).map(objective);
    },
    async createSegment(ownerId, record) {
      db.prepare(
        'INSERT INTO growth_segments (id, owner_id, organisation_id, name, description, criteria_json, manual_include_json, manual_exclude_json, consent_required, source, data_freshness, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      ).run(
        record.id,
        ownerId,
        record.organisationId,
        record.name,
        record.description,
        json(record.criteria),
        json(record.manualIncludeContactIds),
        json(record.manualExcludeContactIds),
        record.consentRequired ? 1 : 0,
        record.source,
        record.dataFreshness,
        record.createdAt,
        record.updatedAt,
      );
      return (await this.getSegment(ownerId, record.id))!;
    },
    async updateSegment(ownerId, id, patch) {
      updateRow('growth_segments', ownerId, id, patch, {
        name: 'name',
        description: 'description',
        criteria: 'criteria_json',
        manualIncludeContactIds: 'manual_include_json',
        manualExcludeContactIds: 'manual_exclude_json',
        consentRequired: 'consent_required',
        source: 'source',
        dataFreshness: 'data_freshness',
      });
      return this.getSegment(ownerId, id);
    },
    async getSegment(ownerId, id) {
      const row = one('SELECT * FROM growth_segments WHERE owner_id = ? AND id = ?', [ownerId, id]);
      return row ? segment(row) : null;
    },
    async listSegments(ownerId, organisationId) {
      return all(
        'SELECT * FROM growth_segments WHERE owner_id = ? AND organisation_id = ? ORDER BY created_at DESC',
        [ownerId, organisationId],
      ).map(segment);
    },
    async createCampaign(ownerId, record) {
      db.prepare(
        'INSERT INTO growth_campaigns (id, owner_id, organisation_id, objective_id, segment_id, business_workspace_id, title, objective, value_proposition, channel, status, current_version_id, budget_estimate_minor, currency, planned_start_at, planned_end_at, success_metrics_json, measurement_source, required_approvals_json, approved_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      ).run(
        record.id,
        ownerId,
        record.organisationId,
        record.objectiveId,
        record.segmentId,
        record.businessWorkspaceId,
        record.title,
        record.objective,
        record.valueProposition,
        record.channel,
        record.status,
        record.currentVersionId,
        record.budgetEstimateMinor,
        record.currency,
        record.plannedStartAt,
        record.plannedEndAt,
        json(record.successMetrics),
        record.measurementSource,
        json(record.requiredApprovals),
        record.approvedAt,
        record.createdAt,
        record.updatedAt,
      );
      return (await this.getCampaign(ownerId, record.id))!;
    },
    async updateCampaign(ownerId, id, patch) {
      updateRow('growth_campaigns', ownerId, id, patch, {
        objectiveId: 'objective_id',
        segmentId: 'segment_id',
        businessWorkspaceId: 'business_workspace_id',
        title: 'title',
        objective: 'objective',
        valueProposition: 'value_proposition',
        channel: 'channel',
        status: 'status',
        currentVersionId: 'current_version_id',
        budgetEstimateMinor: 'budget_estimate_minor',
        currency: 'currency',
        plannedStartAt: 'planned_start_at',
        plannedEndAt: 'planned_end_at',
        successMetrics: 'success_metrics_json',
        measurementSource: 'measurement_source',
        requiredApprovals: 'required_approvals_json',
        approvedAt: 'approved_at',
      });
      return this.getCampaign(ownerId, id);
    },
    async getCampaign(ownerId, id) {
      const row = one('SELECT * FROM growth_campaigns WHERE owner_id = ? AND id = ?', [
        ownerId,
        id,
      ]);
      return row ? campaign(row) : null;
    },
    async listCampaigns(ownerId, organisationId) {
      return all(
        'SELECT * FROM growth_campaigns WHERE owner_id = ? AND organisation_id = ? ORDER BY created_at DESC',
        [ownerId, organisationId],
      ).map(campaign);
    },
    async createCampaignVersion(ownerId, record) {
      db.prepare(
        'INSERT INTO growth_campaign_versions (id, owner_id, organisation_id, campaign_id, version, payload_json, content_hash, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      ).run(
        record.id,
        ownerId,
        record.organisationId,
        record.campaignId,
        record.version,
        json(record.payload),
        record.contentHash,
        record.createdBy,
        record.createdAt,
      );
      return record;
    },
    async listCampaignVersions(ownerId, campaignId) {
      return all(
        'SELECT * FROM growth_campaign_versions WHERE owner_id = ? AND campaign_id = ? ORDER BY version DESC',
        [ownerId, campaignId],
      ).map(campaignVersion);
    },
    async createContent(ownerId, record) {
      db.prepare(
        'INSERT INTO growth_content_assets (id, owner_id, organisation_id, campaign_id, kind, title, body, source_refs_json, brand_voice, status, version, generated_by, provider_model, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      ).run(
        record.id,
        ownerId,
        record.organisationId,
        record.campaignId,
        record.kind,
        record.title,
        record.body,
        json(record.sourceRefs),
        record.brandVoice,
        record.status,
        record.version,
        record.generatedBy,
        record.providerModel,
        record.createdAt,
        record.updatedAt,
      );
      return (await this.getContent(ownerId, record.id))!;
    },
    async updateContent(ownerId, id, patch) {
      updateRow('growth_content_assets', ownerId, id, patch, {
        campaignId: 'campaign_id',
        kind: 'kind',
        title: 'title',
        body: 'body',
        sourceRefs: 'source_refs_json',
        brandVoice: 'brand_voice',
        status: 'status',
        version: 'version',
        generatedBy: 'generated_by',
        providerModel: 'provider_model',
      });
      return this.getContent(ownerId, id);
    },
    async getContent(ownerId, id) {
      const row = one('SELECT * FROM growth_content_assets WHERE owner_id = ? AND id = ?', [
        ownerId,
        id,
      ]);
      return row ? content(row) : null;
    },
    async listContent(ownerId, organisationId) {
      return all(
        'SELECT * FROM growth_content_assets WHERE owner_id = ? AND organisation_id = ? ORDER BY created_at DESC',
        [ownerId, organisationId],
      ).map(content);
    },
    async createContentVersion(ownerId, record) {
      db.prepare(
        'INSERT INTO growth_content_versions (id, owner_id, organisation_id, content_asset_id, version, title, body, source_refs_json, brand_voice, status, generated_by, provider_model, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      ).run(
        record.id,
        ownerId,
        record.organisationId,
        record.contentAssetId,
        record.version,
        record.title,
        record.body,
        json(record.sourceRefs),
        record.brandVoice,
        record.status,
        record.generatedBy,
        record.providerModel,
        record.createdAt,
      );
      return record;
    },
    async listContentVersions(ownerId, contentAssetId) {
      return all(
        'SELECT * FROM growth_content_versions WHERE owner_id = ? AND content_asset_id = ? ORDER BY version DESC',
        [ownerId, contentAssetId],
      ).map(contentVersion);
    },
    async createLead(ownerId, record) {
      db.prepare(
        'INSERT INTO growth_leads (id, owner_id, organisation_id, campaign_id, contact_id, source, attribution_method, status, qualification, consent_status, consent_source, suppression_reason, opportunity_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      ).run(
        record.id,
        ownerId,
        record.organisationId,
        record.campaignId,
        record.contactId,
        record.source,
        record.attributionMethod,
        record.status,
        record.qualification,
        record.consentStatus,
        record.consentSource,
        record.suppressionReason,
        record.opportunityId,
        record.createdAt,
        record.updatedAt,
      );
      return (await this.getLead(ownerId, record.id))!;
    },
    async updateLead(ownerId, id, patch) {
      updateRow('growth_leads', ownerId, id, patch, {
        campaignId: 'campaign_id',
        contactId: 'contact_id',
        source: 'source',
        attributionMethod: 'attribution_method',
        status: 'status',
        qualification: 'qualification',
        consentStatus: 'consent_status',
        consentSource: 'consent_source',
        suppressionReason: 'suppression_reason',
        opportunityId: 'opportunity_id',
      });
      return this.getLead(ownerId, id);
    },
    async getLead(ownerId, id) {
      const row = one('SELECT * FROM growth_leads WHERE owner_id = ? AND id = ?', [ownerId, id]);
      return row ? lead(row) : null;
    },
    async listLeads(ownerId, organisationId) {
      return all(
        'SELECT * FROM growth_leads WHERE owner_id = ? AND organisation_id = ? ORDER BY created_at DESC',
        [ownerId, organisationId],
      ).map(lead);
    },
    async findLeadByContact(ownerId, organisationId, contactId, campaignId) {
      const row = campaignId
        ? one(
            'SELECT * FROM growth_leads WHERE owner_id = ? AND organisation_id = ? AND contact_id = ? AND campaign_id = ?',
            [ownerId, organisationId, contactId, campaignId],
          )
        : one(
            'SELECT * FROM growth_leads WHERE owner_id = ? AND organisation_id = ? AND contact_id = ? AND campaign_id IS NULL',
            [ownerId, organisationId, contactId],
          );
      return row ? lead(row) : null;
    },
    async createExperiment(ownerId, record) {
      db.prepare(
        'INSERT INTO growth_experiments (id, owner_id, organisation_id, campaign_id, segment_id, title, hypothesis, intervention, control_method, primary_metric, secondary_metrics_json, start_at, end_at, sample_size_limitations, status, result, decision, completed_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      ).run(
        record.id,
        ownerId,
        record.organisationId,
        record.campaignId,
        record.segmentId,
        record.title,
        record.hypothesis,
        record.intervention,
        record.controlMethod,
        record.primaryMetric,
        json(record.secondaryMetrics),
        record.startAt,
        record.endAt,
        record.sampleSizeLimitations,
        record.status,
        record.result,
        record.decision,
        record.completedAt,
        record.createdAt,
        record.updatedAt,
      );
      return (await this.getExperiment(ownerId, record.id))!;
    },
    async updateExperiment(ownerId, id, patch) {
      updateRow('growth_experiments', ownerId, id, patch, {
        campaignId: 'campaign_id',
        segmentId: 'segment_id',
        title: 'title',
        hypothesis: 'hypothesis',
        intervention: 'intervention',
        controlMethod: 'control_method',
        primaryMetric: 'primary_metric',
        secondaryMetrics: 'secondary_metrics_json',
        startAt: 'start_at',
        endAt: 'end_at',
        sampleSizeLimitations: 'sample_size_limitations',
        status: 'status',
        result: 'result',
        decision: 'decision',
        completedAt: 'completed_at',
      });
      return this.getExperiment(ownerId, id);
    },
    async getExperiment(ownerId, id) {
      const row = one('SELECT * FROM growth_experiments WHERE owner_id = ? AND id = ?', [
        ownerId,
        id,
      ]);
      return row ? experiment(row) : null;
    },
    async listExperiments(ownerId, organisationId) {
      return all(
        'SELECT * FROM growth_experiments WHERE owner_id = ? AND organisation_id = ? ORDER BY created_at DESC',
        [ownerId, organisationId],
      ).map(experiment);
    },
    async createObservation(ownerId, record) {
      db.prepare(
        'INSERT INTO growth_experiment_observations (id, owner_id, organisation_id, experiment_id, metric, value, unit, source, period_start, period_end, collected_at, verification_status, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      ).run(
        record.id,
        ownerId,
        record.organisationId,
        record.experimentId,
        record.metric,
        record.value,
        record.unit,
        record.source,
        record.periodStart,
        record.periodEnd,
        record.collectedAt,
        record.verificationStatus,
        record.note,
        record.createdAt,
      );
      return record;
    },
    async listObservations(ownerId, experimentId) {
      return all(
        'SELECT * FROM growth_experiment_observations WHERE owner_id = ? AND experiment_id = ? ORDER BY collected_at DESC',
        [ownerId, experimentId],
      ).map(observation);
    },
    async createMetric(ownerId, record) {
      db.prepare(
        'INSERT INTO growth_metrics (id, owner_id, organisation_id, campaign_id, experiment_id, metric, value, unit, source, period_start, period_end, collected_at, verification_status, attribution_method, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      ).run(
        record.id,
        ownerId,
        record.organisationId,
        record.campaignId,
        record.experimentId,
        record.metric,
        record.value,
        record.unit,
        record.source,
        record.periodStart,
        record.periodEnd,
        record.collectedAt,
        record.verificationStatus,
        record.attributionMethod,
        record.note,
        record.createdAt,
      );
      return record;
    },
    async listMetrics(ownerId, organisationId, campaignId) {
      return campaignId
        ? all(
            'SELECT * FROM growth_metrics WHERE owner_id = ? AND organisation_id = ? AND campaign_id = ? ORDER BY collected_at DESC',
            [ownerId, organisationId, campaignId],
          ).map(metric)
        : all(
            'SELECT * FROM growth_metrics WHERE owner_id = ? AND organisation_id = ? ORDER BY collected_at DESC',
            [ownerId, organisationId],
          ).map(metric);
    },
    async createReport(ownerId, record) {
      db.prepare(
        'INSERT INTO growth_reports (id, owner_id, organisation_id, campaign_id, report_type, title, markdown, generated_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      ).run(
        record.id,
        ownerId,
        record.organisationId,
        record.campaignId,
        record.reportType,
        record.title,
        record.markdown,
        record.generatedAt,
        record.createdBy,
      );
      return record;
    },
    async listReports(ownerId, organisationId) {
      return all(
        'SELECT * FROM growth_reports WHERE owner_id = ? AND organisation_id = ? ORDER BY generated_at DESC',
        [ownerId, organisationId],
      ).map(report);
    },
    async createExternalConnection(ownerId, record) {
      db.prepare(
        `INSERT INTO growth_external_connections
           (id, owner_id, organisation_id, provider, account_ref, account_label, property_ref, property_label,
            status, scopes_json, last_verified_at, last_sync_at, last_success_at, last_error_code,
            last_error_detail, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        record.id,
        ownerId,
        record.organisationId,
        record.provider,
        record.accountRef,
        record.accountLabel,
        record.propertyRef,
        record.propertyLabel,
        record.status,
        JSON.stringify(record.scopes),
        record.lastVerifiedAt,
        record.lastSyncAt,
        record.lastSuccessAt,
        record.lastErrorCode,
        record.lastErrorDetail,
        record.createdAt,
        record.updatedAt,
      );
      return record;
    },
    async updateExternalConnection(ownerId, id, patch) {
      const { scopes, ...fields } = patch;
      updateRow('growth_external_connections', ownerId, id, fields, {
        accountRef: 'account_ref',
        accountLabel: 'account_label',
        propertyRef: 'property_ref',
        propertyLabel: 'property_label',
        status: 'status',
        lastVerifiedAt: 'last_verified_at',
        lastSyncAt: 'last_sync_at',
        lastSuccessAt: 'last_success_at',
        lastErrorCode: 'last_error_code',
        lastErrorDetail: 'last_error_detail',
      });
      if (scopes !== undefined)
        db.prepare(
          'UPDATE growth_external_connections SET scopes_json = ?, updated_at = ? WHERE owner_id = ? AND id = ?',
        ).run(JSON.stringify(scopes), now(), ownerId, id);
      const row = one('SELECT * FROM growth_external_connections WHERE owner_id = ? AND id = ?', [
        ownerId,
        id,
      ]);
      return row ? externalConnection(row) : null;
    },
    async getExternalConnection(ownerId, id) {
      const row = one('SELECT * FROM growth_external_connections WHERE owner_id = ? AND id = ?', [
        ownerId,
        id,
      ]);
      return row ? externalConnection(row) : null;
    },
    async findExternalConnection(ownerId, organisationId, provider, propertyRef) {
      const row = one(
        'SELECT * FROM growth_external_connections WHERE owner_id = ? AND organisation_id = ? AND provider = ? AND property_ref = ?',
        [ownerId, organisationId, provider, propertyRef],
      );
      return row ? externalConnection(row) : null;
    },
    async listExternalConnections(ownerId, organisationId) {
      return all(
        'SELECT * FROM growth_external_connections WHERE owner_id = ? AND organisation_id = ? ORDER BY provider, created_at DESC',
        [ownerId, organisationId],
      ).map(externalConnection);
    },
    async insertExternalObservation(ownerId, record) {
      const result = db
        .prepare(
          `INSERT INTO growth_external_observations
             (id, owner_id, organisation_id, connection_id, provider, metric, value, unit, currency,
              dimensions_json, period_start, period_end, observed_at, provider_ref, verification_status,
              source_metadata_json, dedupe_key, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT (owner_id, dedupe_key) DO NOTHING`,
        )
        .run(
          record.id,
          ownerId,
          record.organisationId,
          record.connectionId,
          record.provider,
          record.metric,
          record.value,
          record.unit,
          record.currency,
          JSON.stringify(record.dimensions),
          record.periodStart,
          record.periodEnd,
          record.observedAt,
          record.providerRef,
          record.verificationStatus,
          JSON.stringify(record.sourceMetadata),
          record.dedupeKey,
          record.createdAt,
        );
      return Number(result.changes) > 0;
    },
    async listExternalObservations(ownerId, organisationId, connectionId) {
      return connectionId
        ? all(
            'SELECT * FROM growth_external_observations WHERE owner_id = ? AND organisation_id = ? AND connection_id = ? ORDER BY observed_at DESC, period_start DESC',
            [ownerId, organisationId, connectionId],
          ).map(externalObservation)
        : all(
            'SELECT * FROM growth_external_observations WHERE owner_id = ? AND organisation_id = ? ORDER BY observed_at DESC, period_start DESC',
            [ownerId, organisationId],
          ).map(externalObservation);
    },
    async createExternalSyncRun(ownerId, record) {
      db.prepare(
        `INSERT INTO growth_external_sync_runs
           (id, owner_id, organisation_id, connection_id, provider, mode, status, range_start, range_end,
            records_read, records_written, records_deduplicated, partial, error_code, error_detail,
            warnings_json, started_at, completed_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        record.id,
        ownerId,
        record.organisationId,
        record.connectionId,
        record.provider,
        record.mode,
        record.status,
        record.rangeStart,
        record.rangeEnd,
        record.recordsRead,
        record.recordsWritten,
        record.recordsDeduplicated,
        record.partial ? 1 : 0,
        record.errorCode,
        record.errorDetail,
        JSON.stringify(record.warnings),
        record.startedAt,
        record.completedAt,
        record.createdAt,
      );
      return record;
    },
    async updateExternalSyncRun(ownerId, id, patch) {
      const map: Record<string, string> = {
        status: 'status',
        recordsRead: 'records_read',
        recordsWritten: 'records_written',
        recordsDeduplicated: 'records_deduplicated',
        partial: 'partial',
        errorCode: 'error_code',
        errorDetail: 'error_detail',
        warnings: 'warnings_json',
        completedAt: 'completed_at',
      };
      const entries = Object.entries(patch).filter(
        ([key, value]) => value !== undefined && map[key] !== undefined,
      );
      if (entries.length > 0) {
        db.prepare(
          `UPDATE growth_external_sync_runs SET ${entries.map(([key]) => `${map[key]} = ?`).join(', ')} WHERE owner_id = ? AND id = ?`,
        ).run(
          ...(entries.map(([key, value]) =>
            key === 'warnings'
              ? JSON.stringify(value)
              : key === 'partial'
                ? value
                  ? 1
                  : 0
                : value,
          ) as never[]),
          ownerId,
          id,
        );
      }
      const row = one('SELECT * FROM growth_external_sync_runs WHERE owner_id = ? AND id = ?', [
        ownerId,
        id,
      ]);
      return row ? externalSyncRun(row) : null;
    },
    async listExternalSyncRuns(ownerId, organisationId, connectionId, limit = 50) {
      const bounded = Math.min(200, Math.max(1, limit));
      return connectionId
        ? all(
            'SELECT * FROM growth_external_sync_runs WHERE owner_id = ? AND organisation_id = ? AND connection_id = ? ORDER BY started_at DESC LIMIT ?',
            [ownerId, organisationId, connectionId, bounded],
          ).map(externalSyncRun)
        : all(
            'SELECT * FROM growth_external_sync_runs WHERE owner_id = ? AND organisation_id = ? ORDER BY started_at DESC LIMIT ?',
            [ownerId, organisationId, bounded],
          ).map(externalSyncRun);
    },
    async latestExternalSyncRun(ownerId, connectionId) {
      const row = one(
        'SELECT * FROM growth_external_sync_runs WHERE owner_id = ? AND connection_id = ? ORDER BY started_at DESC LIMIT 1',
        [ownerId, connectionId],
      );
      return row ? externalSyncRun(row) : null;
    },
    async createExternalBackfill(ownerId, record) {
      db.prepare(
        `INSERT INTO growth_external_backfills
           (id, owner_id, organisation_id, connection_id, provider, requested_start, requested_end,
            cursor_date, chunk_days, status, total_days, completed_days, records_read, records_written,
            records_deduplicated, partial, error_code, error_detail, warnings_json, created_at, updated_at,
            started_at, completed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        record.id,
        ownerId,
        record.organisationId,
        record.connectionId,
        record.provider,
        record.requestedStart,
        record.requestedEnd,
        record.cursorDate,
        record.chunkDays,
        record.status,
        record.totalDays,
        record.completedDays,
        record.recordsRead,
        record.recordsWritten,
        record.recordsDeduplicated,
        record.partial ? 1 : 0,
        record.errorCode,
        record.errorDetail,
        JSON.stringify(record.warnings),
        record.createdAt,
        record.updatedAt,
        record.startedAt,
        record.completedAt,
      );
      return record;
    },
    async updateExternalBackfill(ownerId, id, patch) {
      const map: Record<string, string> = {
        cursorDate: 'cursor_date',
        status: 'status',
        completedDays: 'completed_days',
        recordsRead: 'records_read',
        recordsWritten: 'records_written',
        recordsDeduplicated: 'records_deduplicated',
        partial: 'partial',
        errorCode: 'error_code',
        errorDetail: 'error_detail',
        warnings: 'warnings_json',
        updatedAt: 'updated_at',
        startedAt: 'started_at',
        completedAt: 'completed_at',
      };
      const entries = Object.entries(patch).filter(
        ([key, value]) => value !== undefined && map[key] !== undefined,
      );
      if (entries.length > 0) {
        db.prepare(
          `UPDATE growth_external_backfills SET ${entries.map(([key]) => `${map[key]} = ?`).join(', ')} WHERE owner_id = ? AND id = ?`,
        ).run(
          ...(entries.map(([key, value]) =>
            key === 'warnings'
              ? JSON.stringify(value)
              : key === 'partial'
                ? value
                  ? 1
                  : 0
                : value,
          ) as never[]),
          ownerId,
          id,
        );
      }
      const row = one('SELECT * FROM growth_external_backfills WHERE owner_id = ? AND id = ?', [
        ownerId,
        id,
      ]);
      return row ? externalBackfill(row) : null;
    },
    async getExternalBackfill(ownerId, id) {
      const row = one('SELECT * FROM growth_external_backfills WHERE owner_id = ? AND id = ?', [
        ownerId,
        id,
      ]);
      return row ? externalBackfill(row) : null;
    },
    async listExternalBackfills(ownerId, organisationId, connectionId) {
      return connectionId
        ? all(
            'SELECT * FROM growth_external_backfills WHERE owner_id = ? AND organisation_id = ? AND connection_id = ? ORDER BY created_at DESC',
            [ownerId, organisationId, connectionId],
          ).map(externalBackfill)
        : all(
            'SELECT * FROM growth_external_backfills WHERE owner_id = ? AND organisation_id = ? ORDER BY created_at DESC',
            [ownerId, organisationId],
          ).map(externalBackfill);
    },
    async createGrowthFinding(ownerId, record) {
      const result = db
        .prepare(
          `INSERT INTO growth_findings
             (id, owner_id, organisation_id, connection_id, provider, section, metric, dimensions_json,
              current_start, current_end, previous_start, previous_end, current_value, previous_value,
              change_absolute, change_percent, calculation, evidence_quality, confidence,
              limitations_json, evidence_json, dedupe_key, status, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT (owner_id, dedupe_key) DO NOTHING`,
        )
        .run(
          record.id,
          ownerId,
          record.organisationId,
          record.connectionId,
          record.provider,
          record.section,
          record.metric,
          JSON.stringify(record.dimensions),
          record.currentStart,
          record.currentEnd,
          record.previousStart,
          record.previousEnd,
          record.currentValue,
          record.previousValue,
          record.changeAbsolute,
          record.changePercent,
          record.calculation,
          record.evidenceQuality,
          record.confidence,
          JSON.stringify(record.limitations),
          JSON.stringify(record.evidence),
          record.dedupeKey,
          record.status,
          record.createdAt,
          record.updatedAt,
        );
      if (Number(result.changes) === 0) return null;
      return record;
    },
    async listGrowthFindings(ownerId, organisationId, connectionId) {
      return connectionId
        ? all(
            'SELECT * FROM growth_findings WHERE owner_id = ? AND organisation_id = ? AND connection_id = ? ORDER BY created_at DESC',
            [ownerId, organisationId, connectionId],
          ).map(growthFinding)
        : all(
            'SELECT * FROM growth_findings WHERE owner_id = ? AND organisation_id = ? ORDER BY created_at DESC',
            [ownerId, organisationId],
          ).map(growthFinding);
    },
    async getGrowthFinding(ownerId, id) {
      const row = one('SELECT * FROM growth_findings WHERE owner_id = ? AND id = ?', [ownerId, id]);
      return row ? growthFinding(row) : null;
    },
    async updateGrowthFinding(ownerId, id, patch) {
      updateRow('growth_findings', ownerId, id, patch, {
        status: 'status',
        updatedAt: 'updated_at',
      });
      const row = one('SELECT * FROM growth_findings WHERE owner_id = ? AND id = ?', [ownerId, id]);
      return row ? growthFinding(row) : null;
    },
    async createGrowthRecommendation(ownerId, record) {
      db.prepare(
        `INSERT INTO growth_finding_recommendations
           (id, owner_id, organisation_id, finding_id, action_type, title, recommendation,
            evidence_json, uncertainty, status, converted_ref_type, converted_ref_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        record.id,
        ownerId,
        record.organisationId,
        record.findingId,
        record.actionType,
        record.title,
        record.recommendation,
        JSON.stringify(record.evidence),
        record.uncertainty,
        record.status,
        record.convertedRefType,
        record.convertedRefId,
        record.createdAt,
        record.updatedAt,
      );
      return record;
    },
    async getGrowthRecommendation(ownerId, id) {
      const row = one(
        'SELECT * FROM growth_finding_recommendations WHERE owner_id = ? AND id = ?',
        [ownerId, id],
      );
      return row ? growthRecommendation(row) : null;
    },
    async listGrowthRecommendations(ownerId, organisationId, findingId) {
      return findingId
        ? all(
            'SELECT * FROM growth_finding_recommendations WHERE owner_id = ? AND organisation_id = ? AND finding_id = ? ORDER BY created_at DESC',
            [ownerId, organisationId, findingId],
          ).map(growthRecommendation)
        : all(
            'SELECT * FROM growth_finding_recommendations WHERE owner_id = ? AND organisation_id = ? ORDER BY created_at DESC',
            [ownerId, organisationId],
          ).map(growthRecommendation);
    },
    async updateGrowthRecommendation(ownerId, id, patch) {
      const map: Record<string, string> = {
        status: 'status',
        convertedRefType: 'converted_ref_type',
        convertedRefId: 'converted_ref_id',
        updatedAt: 'updated_at',
      };
      const entries = Object.entries(patch).filter(
        ([key, value]) => value !== undefined && map[key] !== undefined,
      );
      if (entries.length > 0) {
        db.prepare(
          `UPDATE growth_finding_recommendations SET ${entries.map(([key]) => `${map[key]} = ?`).join(', ')} WHERE owner_id = ? AND id = ?`,
        ).run(...(entries.map(([, value]) => value) as never[]), ownerId, id);
      }
      const row = one(
        'SELECT * FROM growth_finding_recommendations WHERE owner_id = ? AND id = ?',
        [ownerId, id],
      );
      return row ? growthRecommendation(row) : null;
    },
  };
}

let repository: GrowthOperationsRepository | null = null;
export function getGrowthOperationsRepository(): GrowthOperationsRepository {
  repository ??= createGrowthOperationsRepository();
  return repository;
}
export function resetGrowthOperationsRepositoryForTests(): void {
  repository = null;
}
