/* eslint-disable @typescript-eslint/require-await -- node:sqlite is synchronous; the repository contract stays Promise-based. */
import type { DatabaseSync } from 'node:sqlite';

import { getDatabase } from '@/lib/db';
import { NotFoundError } from '@/lib/platform/errors';

import type {
  BusinessEvidenceItem,
  BusinessModelRecord,
  BusinessMonitorRecord,
  BusinessReportRecord,
  BusinessRepository,
  BusinessWorkspaceRecord,
  CompetitorObservationRecord,
  CompetitorRecord,
  CustomerResearchRecord,
  GrowthMilestone,
  GrowthPlanRecord,
  MarketResearchRecord,
  MarketingExperimentRecord,
  OpportunityRecord,
  ReportType,
} from './types';

type Row = Record<string, unknown>;

function text(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function requiredText(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function numberValue(value: unknown): number {
  return typeof value === 'number' ? value : Number(value ?? 0);
}

function booleanValue(value: unknown): boolean {
  return numberValue(value) === 1;
}

function stringArray(value: unknown): string[] {
  if (typeof value !== 'string') return [];
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed)
      ? parsed.filter((entry): entry is string => typeof entry === 'string')
      : [];
  } catch {
    return [];
  }
}

function evidenceArray(value: unknown): BusinessEvidenceItem[] {
  if (typeof value !== 'string') return [];
  try {
    const parsed: unknown = JSON.parse(value);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (entry): entry is Record<string, unknown> => Boolean(entry) && typeof entry === 'object',
      )
      .map((entry) => ({
        claim: requiredText(entry.claim),
        sourceUrl: text(entry.sourceUrl),
        sourceTitle: text(entry.sourceTitle),
        researchId: text(entry.researchId),
        evidenceId: text(entry.evidenceId),
      }))
      .filter((entry) => entry.claim.length > 0);
  } catch {
    return [];
  }
}

function objectValue(value: unknown): Record<string, unknown> {
  if (typeof value !== 'string') return {};
  try {
    const parsed: unknown = JSON.parse(value);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function json(value: unknown): string {
  return JSON.stringify(value ?? null);
}

function workspaceRecord(row: Row): BusinessWorkspaceRecord {
  return {
    id: requiredText(row.id),
    ownerId: requiredText(row.owner_id),
    name: requiredText(row.name),
    businessName: requiredText(row.business_name),
    description: requiredText(row.description),
    industry: text(row.industry),
    geography: text(row.geography),
    stage: requiredText(row.stage) as BusinessWorkspaceRecord['stage'],
    targetCustomer: text(row.target_customer),
    businessModel: text(row.business_model),
    websiteUrl: text(row.website_url),
    currency: requiredText(row.currency) || 'NGN',
    objectives: stringArray(row.objectives_json),
    constraints: stringArray(row.constraints_json),
    archivedAt: text(row.archived_at),
    createdAt: requiredText(row.created_at),
    updatedAt: requiredText(row.updated_at),
  };
}

function marketResearchRecord(row: Row): MarketResearchRecord {
  return {
    id: requiredText(row.id),
    ownerId: requiredText(row.owner_id),
    workspaceId: requiredText(row.workspace_id),
    title: requiredText(row.title),
    researchKind: requiredText(row.research_kind) as MarketResearchRecord['researchKind'],
    industry: text(row.industry),
    country: text(row.country),
    region: text(row.region),
    customerSegment: text(row.customer_segment),
    productCategory: text(row.product_category),
    businessModel: text(row.business_model),
    problem: text(row.problem),
    objective: requiredText(row.objective),
    status: requiredText(row.status) as MarketResearchRecord['status'],
    researchId: text(row.research_id),
    errorDetail: text(row.error_detail),
    lastSyncedAt: text(row.last_synced_at),
    createdAt: requiredText(row.created_at),
    updatedAt: requiredText(row.updated_at),
  };
}

function competitorRecord(row: Row): CompetitorRecord {
  return {
    id: requiredText(row.id),
    ownerId: requiredText(row.owner_id),
    workspaceId: requiredText(row.workspace_id),
    name: requiredText(row.name),
    websiteUrl: text(row.website_url),
    industry: text(row.industry),
    geography: text(row.geography),
    products: stringArray(row.products_json),
    customerSegments: stringArray(row.customer_segments_json),
    pricingSummary: text(row.pricing_summary),
    positioning: text(row.positioning),
    businessModel: text(row.business_model),
    strengths: stringArray(row.strengths_json),
    weaknesses: stringArray(row.weaknesses_json),
    risks: stringArray(row.risks_json),
    evidenceLevel: requiredText(row.evidence_level) as CompetitorRecord['evidenceLevel'],
    sourceUrl: text(row.source_url),
    researchId: text(row.research_id),
    lastCheckedAt: text(row.last_checked_at),
    archivedAt: text(row.archived_at),
    createdAt: requiredText(row.created_at),
    updatedAt: requiredText(row.updated_at),
  };
}

function observationRecord(row: Row): CompetitorObservationRecord {
  return {
    id: requiredText(row.id),
    ownerId: requiredText(row.owner_id),
    competitorId: requiredText(row.competitor_id),
    observationType: requiredText(
      row.observation_type,
    ) as CompetitorObservationRecord['observationType'],
    title: requiredText(row.title),
    summary: requiredText(row.summary),
    sourceUrl: text(row.source_url),
    sourceTitle: text(row.source_title),
    observedAt: text(row.observed_at),
    evidenceLevel: requiredText(row.evidence_level) as CompetitorObservationRecord['evidenceLevel'],
    researchId: text(row.research_id),
    fingerprint: requiredText(row.fingerprint),
    createdAt: requiredText(row.created_at),
  };
}

function customerRecord(row: Row): CustomerResearchRecord {
  return {
    id: requiredText(row.id),
    ownerId: requiredText(row.owner_id),
    workspaceId: requiredText(row.workspace_id),
    segmentName: requiredText(row.segment_name),
    geography: text(row.geography),
    problemStatement: requiredText(row.problem_statement),
    observedEvidence: evidenceArray(row.observed_evidence_json),
    inferredCharacteristics: stringArray(row.inferred_characteristics_json),
    persona: objectValue(row.persona_json),
    evidenceLevel: requiredText(row.evidence_level) as CustomerResearchRecord['evidenceLevel'],
    confidence: requiredText(row.confidence) as CustomerResearchRecord['confidence'],
    status: requiredText(row.status) as CustomerResearchRecord['status'],
    researchId: text(row.research_id),
    createdAt: requiredText(row.created_at),
    updatedAt: requiredText(row.updated_at),
  };
}

function businessModelRecord(row: Row): BusinessModelRecord {
  return {
    id: requiredText(row.id),
    ownerId: requiredText(row.owner_id),
    workspaceId: requiredText(row.workspace_id),
    name: requiredText(row.name),
    modelType: requiredText(row.model_type) as BusinessModelRecord['modelType'],
    description: requiredText(row.description),
    revenueSources: stringArray(row.revenue_sources_json),
    costStructure: stringArray(row.cost_structure_json),
    distribution: text(row.distribution),
    customerAcquisition: text(row.customer_acquisition),
    retention: text(row.retention),
    operationalRequirements: stringArray(row.operational_requirements_json),
    advantages: stringArray(row.advantages_json),
    scalabilityConstraints: stringArray(row.scalability_constraints_json),
    risks: stringArray(row.risks_json),
    assumptions: stringArray(row.assumptions_json),
    scenarios: stringArray(row.scenarios_json),
    evidenceLevel: requiredText(row.evidence_level) as BusinessModelRecord['evidenceLevel'],
    researchId: text(row.research_id),
    createdAt: requiredText(row.created_at),
    updatedAt: requiredText(row.updated_at),
  };
}

function opportunityRecord(row: Row): OpportunityRecord {
  return {
    id: requiredText(row.id),
    ownerId: requiredText(row.owner_id),
    workspaceId: requiredText(row.workspace_id),
    title: requiredText(row.title),
    description: requiredText(row.description),
    opportunityType: requiredText(row.opportunity_type) as OpportunityRecord['opportunityType'],
    market: text(row.market),
    customer: text(row.customer),
    competitiveContext: text(row.competitive_context),
    evidence: evidenceArray(row.evidence_json),
    difficulty: requiredText(row.difficulty) as OpportunityRecord['difficulty'],
    resources: stringArray(row.resources_json),
    risks: stringArray(row.risks_json),
    validationExperiment: requiredText(row.validation_experiment),
    confidence: requiredText(row.confidence) as OpportunityRecord['confidence'],
    validationPriority: requiredText(
      row.validation_priority,
    ) as OpportunityRecord['validationPriority'],
    status: requiredText(row.status) as OpportunityRecord['status'],
    convertedPlanId: text(row.converted_plan_id),
    convertedMonitorId: text(row.converted_monitor_id),
    researchId: text(row.research_id),
    createdAt: requiredText(row.created_at),
    updatedAt: requiredText(row.updated_at),
  };
}

function milestones(value: unknown): GrowthMilestone[] {
  if (typeof value !== 'string') return [];
  try {
    const parsed: unknown = JSON.parse(value);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (entry): entry is Record<string, unknown> => Boolean(entry) && typeof entry === 'object',
      )
      .map((entry) => ({
        id: requiredText(entry.id),
        title: requiredText(entry.title),
        dueAt: text(entry.dueAt),
        status: requiredText(entry.status) as GrowthMilestone['status'],
        verified: entry.verified === true,
        verificationNote: text(entry.verificationNote),
      }));
  } catch {
    return [];
  }
}

function growthPlanRecord(row: Row): GrowthPlanRecord {
  return {
    id: requiredText(row.id),
    ownerId: requiredText(row.owner_id),
    workspaceId: requiredText(row.workspace_id),
    title: requiredText(row.title),
    objective: requiredText(row.objective),
    horizon: requiredText(row.horizon) as GrowthPlanRecord['horizon'],
    status: requiredText(row.status) as GrowthPlanRecord['status'],
    baseline: stringArray(row.baseline_json),
    targets: stringArray(row.targets_json),
    initiatives: stringArray(row.initiatives_json),
    milestones: milestones(row.milestones_json),
    dependencies: stringArray(row.dependencies_json),
    resources: stringArray(row.resources_json),
    risks: stringArray(row.risks_json),
    measurementMethods: stringArray(row.measurement_methods_json),
    reviewSchedule: text(row.review_schedule),
    reviewDueAt: text(row.review_due_at),
    planId: text(row.plan_id),
    progress: numberValue(row.progress),
    verifiedResult: text(row.verified_result),
    completedAt: text(row.completed_at),
    createdAt: requiredText(row.created_at),
    updatedAt: requiredText(row.updated_at),
  };
}

function experimentRecord(row: Row): MarketingExperimentRecord {
  return {
    id: requiredText(row.id),
    ownerId: requiredText(row.owner_id),
    workspaceId: requiredText(row.workspace_id),
    growthPlanId: text(row.growth_plan_id),
    title: requiredText(row.title),
    hypothesis: requiredText(row.hypothesis),
    targetAudience: requiredText(row.target_audience),
    channel: requiredText(row.channel),
    activity: requiredText(row.activity),
    resources: stringArray(row.resources_json),
    successMetric: requiredText(row.success_metric),
    measurementPeriod: requiredText(row.measurement_period),
    risks: stringArray(row.risks_json),
    evidence: evidenceArray(row.evidence_json),
    status: requiredText(row.status) as MarketingExperimentRecord['status'],
    resultSummary: text(row.result_summary),
    resultVerified: booleanValue(row.result_verified),
    startedAt: text(row.started_at),
    completedAt: text(row.completed_at),
    createdAt: requiredText(row.created_at),
    updatedAt: requiredText(row.updated_at),
  };
}

function reportRecord(row: Row): BusinessReportRecord {
  const citations = (() => {
    if (typeof row.citations_json !== 'string') return [];
    try {
      const parsed: unknown = JSON.parse(row.citations_json);
      if (!Array.isArray(parsed)) return [];
      return parsed
        .filter(
          (entry): entry is Record<string, unknown> => Boolean(entry) && typeof entry === 'object',
        )
        .map((entry) => ({
          title: requiredText(entry.title),
          url: requiredText(entry.url),
          publisher: text(entry.publisher),
          retrievedAt: requiredText(entry.retrievedAt),
        }));
    } catch {
      return [];
    }
  })();
  return {
    id: requiredText(row.id),
    ownerId: requiredText(row.owner_id),
    workspaceId: requiredText(row.workspace_id),
    reportType: requiredText(row.report_type) as BusinessReportRecord['reportType'],
    title: requiredText(row.title),
    version: numberValue(row.version),
    researchId: text(row.research_id),
    markdown: requiredText(row.markdown),
    executiveSummary: requiredText(row.executive_summary),
    findings: stringArray(row.findings_json),
    evidence: evidenceArray(row.evidence_json),
    opportunities: stringArray(row.opportunities_json),
    risks: stringArray(row.risks_json),
    recommendations: stringArray(row.recommendations_json),
    experiments: stringArray(row.experiments_json),
    unknowns: stringArray(row.unknowns_json),
    citations,
    generatedAt: requiredText(row.generated_at),
    createdAt: requiredText(row.created_at),
  };
}

function monitorRecord(row: Row): BusinessMonitorRecord {
  return {
    id: requiredText(row.id),
    ownerId: requiredText(row.owner_id),
    workspaceId: requiredText(row.workspace_id),
    name: requiredText(row.name),
    monitorType: requiredText(row.monitor_type) as BusinessMonitorRecord['monitorType'],
    target: requiredText(row.target),
    objective: requiredText(row.objective),
    cadence: requiredText(row.cadence) as BusinessMonitorRecord['cadence'],
    status: requiredText(row.status) as BusinessMonitorRecord['status'],
    researchMonitorId: text(row.research_monitor_id),
    scheduleId: text(row.schedule_id),
    lastCheckedAt: text(row.last_checked_at),
    lastChangeAt: text(row.last_change_at),
    errorDetail: text(row.error_detail),
    createdAt: requiredText(row.created_at),
    updatedAt: requiredText(row.updated_at),
  };
}

export interface BusinessRepositoryOptions {
  db?: DatabaseSync;
  now?: () => string;
}

export function createBusinessRepository(
  options: BusinessRepositoryOptions = {},
): BusinessRepository {
  const db = options.db ?? getDatabase();
  const now = options.now ?? (() => new Date().toISOString());

  function one(sql: string, params: unknown[]): Row | null {
    return (db.prepare(sql).get(...(params as never[])) as Row | undefined) ?? null;
  }

  function all(sql: string, params: unknown[]): Row[] {
    return db.prepare(sql).all(...(params as never[]));
  }

  function requireRow(row: Row | null, message: string): Row {
    if (!row) throw new NotFoundError(message);
    return row;
  }

  function insertWorkspace(record: BusinessWorkspaceRecord): BusinessWorkspaceRecord {
    db.prepare(
      `INSERT INTO business_workspaces
       (id, owner_id, name, business_name, description, industry, geography, stage,
        target_customer, business_model, website_url, currency, objectives_json,
        constraints_json, archived_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      record.id,
      record.ownerId,
      record.name,
      record.businessName,
      record.description,
      record.industry,
      record.geography,
      record.stage,
      record.targetCustomer,
      record.businessModel,
      record.websiteUrl,
      record.currency,
      json(record.objectives),
      json(record.constraints),
      record.archivedAt,
      record.createdAt,
      record.updatedAt,
    );
    return record;
  }

  function updateWorkspaceRow(record: BusinessWorkspaceRecord): BusinessWorkspaceRecord {
    db.prepare(
      `UPDATE business_workspaces SET name = ?, business_name = ?, description = ?, industry = ?,
       geography = ?, stage = ?, target_customer = ?, business_model = ?, website_url = ?,
       currency = ?, objectives_json = ?, constraints_json = ?, archived_at = ?, updated_at = ?
       WHERE owner_id = ? AND id = ?`,
    ).run(
      record.name,
      record.businessName,
      record.description,
      record.industry,
      record.geography,
      record.stage,
      record.targetCustomer,
      record.businessModel,
      record.websiteUrl,
      record.currency,
      json(record.objectives),
      json(record.constraints),
      record.archivedAt,
      record.updatedAt,
      record.ownerId,
      record.id,
    );
    return record;
  }

  return {
    async createWorkspace(record) {
      return insertWorkspace(record);
    },

    async updateWorkspace(ownerId, id, patch) {
      const existing = workspaceRecord(
        requireRow(
          one('SELECT * FROM business_workspaces WHERE owner_id = ? AND id = ?', [ownerId, id]),
          'Business workspace not found.',
        ),
      );
      return updateWorkspaceRow({ ...existing, ...patch, ownerId, id, updatedAt: now() });
    },

    async getWorkspace(ownerId, id) {
      const row = one('SELECT * FROM business_workspaces WHERE owner_id = ? AND id = ?', [
        ownerId,
        id,
      ]);
      return row ? workspaceRecord(row) : null;
    },

    async listWorkspaces(ownerId) {
      return all('SELECT * FROM business_workspaces WHERE owner_id = ? ORDER BY updated_at DESC', [
        ownerId,
      ]).map(workspaceRecord);
    },

    async createMarketResearch(record) {
      db.prepare(
        `INSERT INTO business_market_research
         (id, owner_id, workspace_id, title, research_kind, industry, country, region,
          customer_segment, product_category, business_model, problem, objective, status,
          research_id, error_detail, last_synced_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        record.id,
        record.ownerId,
        record.workspaceId,
        record.title,
        record.researchKind,
        record.industry,
        record.country,
        record.region,
        record.customerSegment,
        record.productCategory,
        record.businessModel,
        record.problem,
        record.objective,
        record.status,
        record.researchId,
        record.errorDetail,
        record.lastSyncedAt,
        record.createdAt,
        record.updatedAt,
      );
      return record;
    },

    async updateMarketResearch(ownerId, id, patch) {
      const existing = marketResearchRecord(
        requireRow(
          one('SELECT * FROM business_market_research WHERE owner_id = ? AND id = ?', [
            ownerId,
            id,
          ]),
          'Market research record not found.',
        ),
      );
      const record = { ...existing, ...patch, ownerId, id, updatedAt: now() };
      db.prepare(
        `UPDATE business_market_research SET title = ?, research_kind = ?, industry = ?, country = ?,
         region = ?, customer_segment = ?, product_category = ?, business_model = ?, problem = ?,
         objective = ?, status = ?, research_id = ?, error_detail = ?, last_synced_at = ?,
         updated_at = ? WHERE owner_id = ? AND id = ?`,
      ).run(
        record.title,
        record.researchKind,
        record.industry,
        record.country,
        record.region,
        record.customerSegment,
        record.productCategory,
        record.businessModel,
        record.problem,
        record.objective,
        record.status,
        record.researchId,
        record.errorDetail,
        record.lastSyncedAt,
        record.updatedAt,
        ownerId,
        id,
      );
      return record;
    },

    async getMarketResearch(ownerId, id) {
      const row = one('SELECT * FROM business_market_research WHERE owner_id = ? AND id = ?', [
        ownerId,
        id,
      ]);
      return row ? marketResearchRecord(row) : null;
    },

    async listMarketResearch(ownerId, workspaceId) {
      return all(
        'SELECT * FROM business_market_research WHERE owner_id = ? AND workspace_id = ? ORDER BY created_at DESC',
        [ownerId, workspaceId],
      ).map(marketResearchRecord);
    },

    async createCompetitor(record) {
      db.prepare(
        `INSERT INTO business_competitors
         (id, owner_id, workspace_id, name, website_url, industry, geography, products_json,
          customer_segments_json, pricing_summary, positioning, business_model, strengths_json,
          weaknesses_json, risks_json, evidence_level, source_url, research_id, last_checked_at,
          archived_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        record.id,
        record.ownerId,
        record.workspaceId,
        record.name,
        record.websiteUrl,
        record.industry,
        record.geography,
        json(record.products),
        json(record.customerSegments),
        record.pricingSummary,
        record.positioning,
        record.businessModel,
        json(record.strengths),
        json(record.weaknesses),
        json(record.risks),
        record.evidenceLevel,
        record.sourceUrl,
        record.researchId,
        record.lastCheckedAt,
        record.archivedAt,
        record.createdAt,
        record.updatedAt,
      );
      return record;
    },

    async updateCompetitor(ownerId, id, patch) {
      const existing = competitorRecord(
        requireRow(
          one('SELECT * FROM business_competitors WHERE owner_id = ? AND id = ?', [ownerId, id]),
          'Competitor not found.',
        ),
      );
      const record = { ...existing, ...patch, ownerId, id, updatedAt: now() };
      db.prepare(
        `UPDATE business_competitors SET name = ?, website_url = ?, industry = ?, geography = ?,
         products_json = ?, customer_segments_json = ?, pricing_summary = ?, positioning = ?,
         business_model = ?, strengths_json = ?, weaknesses_json = ?, risks_json = ?,
         evidence_level = ?, source_url = ?, research_id = ?, last_checked_at = ?, archived_at = ?,
         updated_at = ? WHERE owner_id = ? AND id = ?`,
      ).run(
        record.name,
        record.websiteUrl,
        record.industry,
        record.geography,
        json(record.products),
        json(record.customerSegments),
        record.pricingSummary,
        record.positioning,
        record.businessModel,
        json(record.strengths),
        json(record.weaknesses),
        json(record.risks),
        record.evidenceLevel,
        record.sourceUrl,
        record.researchId,
        record.lastCheckedAt,
        record.archivedAt,
        record.updatedAt,
        ownerId,
        id,
      );
      return record;
    },

    async getCompetitor(ownerId, id) {
      const row = one('SELECT * FROM business_competitors WHERE owner_id = ? AND id = ?', [
        ownerId,
        id,
      ]);
      return row ? competitorRecord(row) : null;
    },

    async listCompetitors(ownerId, workspaceId) {
      return all(
        'SELECT * FROM business_competitors WHERE owner_id = ? AND workspace_id = ? AND archived_at IS NULL ORDER BY name',
        [ownerId, workspaceId],
      ).map(competitorRecord);
    },

    async createObservation(record) {
      const result = db
        .prepare(
          `INSERT OR IGNORE INTO business_competitor_observations
           (id, owner_id, competitor_id, observation_type, title, summary, source_url,
            source_title, observed_at, evidence_level, research_id, fingerprint, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          record.id,
          record.ownerId,
          record.competitorId,
          record.observationType,
          record.title,
          record.summary,
          record.sourceUrl,
          record.sourceTitle,
          record.observedAt,
          record.evidenceLevel,
          record.researchId,
          record.fingerprint,
          record.createdAt,
        );
      if (Number(result.changes) > 0) return { record, created: true };
      const existing = one(
        `SELECT * FROM business_competitor_observations
         WHERE owner_id = ? AND competitor_id = ? AND fingerprint = ?`,
        [record.ownerId, record.competitorId, record.fingerprint],
      );
      return {
        record: observationRecord(requireRow(existing, 'Competitor observation not found.')),
        created: false,
      };
    },

    async listObservations(ownerId, competitorId) {
      return all(
        'SELECT * FROM business_competitor_observations WHERE owner_id = ? AND competitor_id = ? ORDER BY created_at DESC',
        [ownerId, competitorId],
      ).map(observationRecord);
    },

    async createCustomerResearch(record) {
      db.prepare(
        `INSERT INTO business_customer_research
         (id, owner_id, workspace_id, segment_name, geography, problem_statement,
          observed_evidence_json, inferred_characteristics_json, persona_json, evidence_level,
          confidence, status, research_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        record.id,
        record.ownerId,
        record.workspaceId,
        record.segmentName,
        record.geography,
        record.problemStatement,
        json(record.observedEvidence),
        json(record.inferredCharacteristics),
        json(record.persona),
        record.evidenceLevel,
        record.confidence,
        record.status,
        record.researchId,
        record.createdAt,
        record.updatedAt,
      );
      return record;
    },

    async listCustomerResearch(ownerId, workspaceId) {
      return all(
        'SELECT * FROM business_customer_research WHERE owner_id = ? AND workspace_id = ? ORDER BY created_at DESC',
        [ownerId, workspaceId],
      ).map(customerRecord);
    },

    async createBusinessModel(record) {
      db.prepare(
        `INSERT INTO business_models
         (id, owner_id, workspace_id, name, model_type, description, revenue_sources_json,
          cost_structure_json, distribution, customer_acquisition, retention,
          operational_requirements_json, advantages_json, scalability_constraints_json,
          risks_json, assumptions_json, scenarios_json, evidence_level, research_id,
          created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        record.id,
        record.ownerId,
        record.workspaceId,
        record.name,
        record.modelType,
        record.description,
        json(record.revenueSources),
        json(record.costStructure),
        record.distribution,
        record.customerAcquisition,
        record.retention,
        json(record.operationalRequirements),
        json(record.advantages),
        json(record.scalabilityConstraints),
        json(record.risks),
        json(record.assumptions),
        json(record.scenarios),
        record.evidenceLevel,
        record.researchId,
        record.createdAt,
        record.updatedAt,
      );
      return record;
    },

    async listBusinessModels(ownerId, workspaceId) {
      return all(
        'SELECT * FROM business_models WHERE owner_id = ? AND workspace_id = ? ORDER BY created_at DESC',
        [ownerId, workspaceId],
      ).map(businessModelRecord);
    },

    async createOpportunity(record) {
      db.prepare(
        `INSERT INTO business_opportunities
         (id, owner_id, workspace_id, title, description, opportunity_type, market, customer,
          competitive_context, evidence_json, difficulty, resources_json, risks_json,
          validation_experiment, confidence, validation_priority, status, converted_plan_id,
          converted_monitor_id, research_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        record.id,
        record.ownerId,
        record.workspaceId,
        record.title,
        record.description,
        record.opportunityType,
        record.market,
        record.customer,
        record.competitiveContext,
        json(record.evidence),
        record.difficulty,
        json(record.resources),
        json(record.risks),
        record.validationExperiment,
        record.confidence,
        record.validationPriority,
        record.status,
        record.convertedPlanId,
        record.convertedMonitorId,
        record.researchId,
        record.createdAt,
        record.updatedAt,
      );
      return record;
    },

    async updateOpportunity(ownerId, id, patch) {
      const existing = opportunityRecord(
        requireRow(
          one('SELECT * FROM business_opportunities WHERE owner_id = ? AND id = ?', [ownerId, id]),
          'Business opportunity not found.',
        ),
      );
      const record = { ...existing, ...patch, ownerId, id, updatedAt: now() };
      db.prepare(
        `UPDATE business_opportunities SET title = ?, description = ?, opportunity_type = ?,
         market = ?, customer = ?, competitive_context = ?, evidence_json = ?, difficulty = ?,
         resources_json = ?, risks_json = ?, validation_experiment = ?, confidence = ?,
         validation_priority = ?, status = ?, converted_plan_id = ?, converted_monitor_id = ?,
         research_id = ?, updated_at = ? WHERE owner_id = ? AND id = ?`,
      ).run(
        record.title,
        record.description,
        record.opportunityType,
        record.market,
        record.customer,
        record.competitiveContext,
        json(record.evidence),
        record.difficulty,
        json(record.resources),
        json(record.risks),
        record.validationExperiment,
        record.confidence,
        record.validationPriority,
        record.status,
        record.convertedPlanId,
        record.convertedMonitorId,
        record.researchId,
        record.updatedAt,
        ownerId,
        id,
      );
      return record;
    },

    async getOpportunity(ownerId, id) {
      const row = one('SELECT * FROM business_opportunities WHERE owner_id = ? AND id = ?', [
        ownerId,
        id,
      ]);
      return row ? opportunityRecord(row) : null;
    },

    async listOpportunities(ownerId, workspaceId) {
      return all(
        'SELECT * FROM business_opportunities WHERE owner_id = ? AND workspace_id = ? ORDER BY created_at DESC',
        [ownerId, workspaceId],
      ).map(opportunityRecord);
    },

    async createGrowthPlan(record) {
      db.prepare(
        `INSERT INTO business_growth_plans
         (id, owner_id, workspace_id, title, objective, horizon, status, baseline_json,
          targets_json, initiatives_json, milestones_json, dependencies_json, resources_json,
          risks_json, measurement_methods_json, review_schedule, review_due_at, plan_id,
          progress, verified_result, completed_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        record.id,
        record.ownerId,
        record.workspaceId,
        record.title,
        record.objective,
        record.horizon,
        record.status,
        json(record.baseline),
        json(record.targets),
        json(record.initiatives),
        json(record.milestones),
        json(record.dependencies),
        json(record.resources),
        json(record.risks),
        json(record.measurementMethods),
        record.reviewSchedule,
        record.reviewDueAt,
        record.planId,
        record.progress,
        record.verifiedResult,
        record.completedAt,
        record.createdAt,
        record.updatedAt,
      );
      return record;
    },

    async updateGrowthPlan(ownerId, id, patch) {
      const existing = growthPlanRecord(
        requireRow(
          one('SELECT * FROM business_growth_plans WHERE owner_id = ? AND id = ?', [ownerId, id]),
          'Growth plan not found.',
        ),
      );
      const record = { ...existing, ...patch, ownerId, id, updatedAt: now() };
      db.prepare(
        `UPDATE business_growth_plans SET title = ?, objective = ?, horizon = ?, status = ?,
         baseline_json = ?, targets_json = ?, initiatives_json = ?, milestones_json = ?,
         dependencies_json = ?, resources_json = ?, risks_json = ?, measurement_methods_json = ?,
         review_schedule = ?, review_due_at = ?, plan_id = ?, progress = ?, verified_result = ?,
         completed_at = ?, updated_at = ? WHERE owner_id = ? AND id = ?`,
      ).run(
        record.title,
        record.objective,
        record.horizon,
        record.status,
        json(record.baseline),
        json(record.targets),
        json(record.initiatives),
        json(record.milestones),
        json(record.dependencies),
        json(record.resources),
        json(record.risks),
        json(record.measurementMethods),
        record.reviewSchedule,
        record.reviewDueAt,
        record.planId,
        record.progress,
        record.verifiedResult,
        record.completedAt,
        record.updatedAt,
        ownerId,
        id,
      );
      return record;
    },

    async getGrowthPlan(ownerId, id) {
      const row = one('SELECT * FROM business_growth_plans WHERE owner_id = ? AND id = ?', [
        ownerId,
        id,
      ]);
      return row ? growthPlanRecord(row) : null;
    },

    async listGrowthPlans(ownerId, workspaceId) {
      return all(
        'SELECT * FROM business_growth_plans WHERE owner_id = ? AND workspace_id = ? ORDER BY created_at DESC',
        [ownerId, workspaceId],
      ).map(growthPlanRecord);
    },

    async createExperiment(record) {
      db.prepare(
        `INSERT INTO business_marketing_experiments
         (id, owner_id, workspace_id, growth_plan_id, title, hypothesis, target_audience, channel,
          activity, resources_json, success_metric, measurement_period, risks_json, evidence_json,
          status, result_summary, result_verified, started_at, completed_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        record.id,
        record.ownerId,
        record.workspaceId,
        record.growthPlanId,
        record.title,
        record.hypothesis,
        record.targetAudience,
        record.channel,
        record.activity,
        json(record.resources),
        record.successMetric,
        record.measurementPeriod,
        json(record.risks),
        json(record.evidence),
        record.status,
        record.resultSummary,
        record.resultVerified ? 1 : 0,
        record.startedAt,
        record.completedAt,
        record.createdAt,
        record.updatedAt,
      );
      return record;
    },

    async updateExperiment(ownerId, id, patch) {
      const existing = experimentRecord(
        requireRow(
          one('SELECT * FROM business_marketing_experiments WHERE owner_id = ? AND id = ?', [
            ownerId,
            id,
          ]),
          'Marketing experiment not found.',
        ),
      );
      const record = { ...existing, ...patch, ownerId, id, updatedAt: now() };
      db.prepare(
        `UPDATE business_marketing_experiments SET growth_plan_id = ?, title = ?, hypothesis = ?,
         target_audience = ?, channel = ?, activity = ?, resources_json = ?, success_metric = ?,
         measurement_period = ?, risks_json = ?, evidence_json = ?, status = ?, result_summary = ?,
         result_verified = ?, started_at = ?, completed_at = ?, updated_at = ?
         WHERE owner_id = ? AND id = ?`,
      ).run(
        record.growthPlanId,
        record.title,
        record.hypothesis,
        record.targetAudience,
        record.channel,
        record.activity,
        json(record.resources),
        record.successMetric,
        record.measurementPeriod,
        json(record.risks),
        json(record.evidence),
        record.status,
        record.resultSummary,
        record.resultVerified ? 1 : 0,
        record.startedAt,
        record.completedAt,
        record.updatedAt,
        ownerId,
        id,
      );
      return record;
    },

    async getExperiment(ownerId, id) {
      const row = one(
        'SELECT * FROM business_marketing_experiments WHERE owner_id = ? AND id = ?',
        [ownerId, id],
      );
      return row ? experimentRecord(row) : null;
    },

    async listExperiments(ownerId, workspaceId) {
      return all(
        'SELECT * FROM business_marketing_experiments WHERE owner_id = ? AND workspace_id = ? ORDER BY created_at DESC',
        [ownerId, workspaceId],
      ).map(experimentRecord);
    },

    async createReport(record) {
      db.prepare(
        `INSERT INTO business_reports
         (id, owner_id, workspace_id, report_type, title, version, research_id, markdown,
          executive_summary, findings_json, evidence_json, opportunities_json, risks_json,
          recommendations_json, experiments_json, unknowns_json, citations_json, generated_at,
          created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        record.id,
        record.ownerId,
        record.workspaceId,
        record.reportType,
        record.title,
        record.version,
        record.researchId,
        record.markdown,
        record.executiveSummary,
        json(record.findings),
        json(record.evidence),
        json(record.opportunities),
        json(record.risks),
        json(record.recommendations),
        json(record.experiments),
        json(record.unknowns),
        json(record.citations),
        record.generatedAt,
        record.createdAt,
      );
      return record;
    },

    async getReport(ownerId, id) {
      const row = one('SELECT * FROM business_reports WHERE owner_id = ? AND id = ?', [
        ownerId,
        id,
      ]);
      return row ? reportRecord(row) : null;
    },

    async listReports(ownerId, workspaceId) {
      return all(
        'SELECT * FROM business_reports WHERE owner_id = ? AND workspace_id = ? ORDER BY created_at DESC',
        [ownerId, workspaceId],
      ).map(reportRecord);
    },

    async nextReportVersion(ownerId, workspaceId, reportType: ReportType) {
      const row = one(
        `SELECT MAX(version) AS version FROM business_reports
         WHERE owner_id = ? AND workspace_id = ? AND report_type = ?`,
        [ownerId, workspaceId, reportType],
      );
      return numberValue(row?.version) + 1;
    },

    async createMonitor(record) {
      db.prepare(
        `INSERT INTO business_monitors
         (id, owner_id, workspace_id, name, monitor_type, target, objective, cadence, status,
          research_monitor_id, schedule_id, last_checked_at, last_change_at, error_detail,
          created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        record.id,
        record.ownerId,
        record.workspaceId,
        record.name,
        record.monitorType,
        record.target,
        record.objective,
        record.cadence,
        record.status,
        record.researchMonitorId,
        record.scheduleId,
        record.lastCheckedAt,
        record.lastChangeAt,
        record.errorDetail,
        record.createdAt,
        record.updatedAt,
      );
      return record;
    },

    async updateMonitor(ownerId, id, patch) {
      const existing = monitorRecord(
        requireRow(
          one('SELECT * FROM business_monitors WHERE owner_id = ? AND id = ?', [ownerId, id]),
          'Business monitor not found.',
        ),
      );
      const record = { ...existing, ...patch, ownerId, id, updatedAt: now() };
      db.prepare(
        `UPDATE business_monitors SET name = ?, monitor_type = ?, target = ?, objective = ?,
         cadence = ?, status = ?, research_monitor_id = ?, schedule_id = ?, last_checked_at = ?,
         last_change_at = ?, error_detail = ?, updated_at = ?
         WHERE owner_id = ? AND id = ?`,
      ).run(
        record.name,
        record.monitorType,
        record.target,
        record.objective,
        record.cadence,
        record.status,
        record.researchMonitorId,
        record.scheduleId,
        record.lastCheckedAt,
        record.lastChangeAt,
        record.errorDetail,
        record.updatedAt,
        ownerId,
        id,
      );
      return record;
    },

    async getMonitor(ownerId, id) {
      const row = one('SELECT * FROM business_monitors WHERE owner_id = ? AND id = ?', [
        ownerId,
        id,
      ]);
      return row ? monitorRecord(row) : null;
    },

    async listMonitors(ownerId, workspaceId) {
      return all(
        'SELECT * FROM business_monitors WHERE owner_id = ? AND workspace_id = ? ORDER BY created_at DESC',
        [ownerId, workspaceId],
      ).map(monitorRecord);
    },

    async counts(ownerId) {
      const count = (table: string): number => {
        const row = one(`SELECT COUNT(*) AS total FROM ${table} WHERE owner_id = ?`, [ownerId]);
        return numberValue(row?.total);
      };
      const activeMonitors = numberValue(
        one(
          "SELECT COUNT(*) AS total FROM business_monitors WHERE owner_id = ? AND status = 'active'",
          [ownerId],
        )?.total,
      );
      return {
        workspaces: count('business_workspaces'),
        marketResearch: count('business_market_research'),
        competitors: count('business_competitors'),
        growthPlans: count('business_growth_plans'),
        opportunities: count('business_opportunities'),
        reports: count('business_reports'),
        activeMonitors,
      };
    },
  };
}

let repository: BusinessRepository | null = null;

export function getBusinessRepository(): BusinessRepository {
  repository ??= createBusinessRepository();
  return repository;
}

export function resetBusinessRepositoryForTests(): void {
  repository = null;
}
