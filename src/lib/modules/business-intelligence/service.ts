import { getMonitoringService, getResearchService } from '@/lib/modules/research';
import { waterflow, type WaterflowBus } from '@/lib/modules/waterflow/bus';
import {
  createEnvelope,
  WATERFLOW_TOPICS,
  type WaterflowTopic,
} from '@/lib/modules/waterflow/events';
import { ConflictError, NotFoundError, ValidationError } from '@/lib/platform/errors';
import { logger } from '@/lib/platform/logger';

import {
  CONFIDENCE_LABELS,
  EVIDENCE_LEVEL_LABELS,
  MARKET_RESEARCH_LABELS,
  OPPORTUNITY_LABELS,
  REPORT_TYPE_LABELS,
  RESEARCH_EVIDENCE_NOTE,
  fingerprintForObservation,
  milestoneProgress,
  opportunityPriority,
  researchObjectiveForCompetitor,
  researchObjectiveForMarket,
  researchObjectiveForMonitor,
  workspaceGeography,
} from './catalog';
import { getBusinessRepository } from './repository';
import type {
  BusinessConfidence,
  BusinessEvidenceItem,
  BusinessIntelligenceServiceOptions,
  BusinessModelRecord,
  BusinessMonitorRecord,
  BusinessOverview,
  BusinessReportRecord,
  BusinessResearchStatus,
  BusinessStatus,
  BusinessWorkspaceRecord,
  CompetitorComparison,
  CompetitorObservationRecord,
  CompetitorRecord,
  CompetitorResearchLaunch,
  CreateBusinessModelInput,
  CreateBusinessMonitorInput,
  CreateCompetitorInput,
  CreateCustomerResearchInput,
  CreateGrowthPlanInput,
  CreateMarketResearchInput,
  CreateMarketingExperimentInput,
  CreateObservationInput,
  CreateOpportunityInput,
  CreateWorkspaceInput,
  CustomerResearchRecord,
  GenerateReportInput,
  GrowthMilestone,
  GrowthPlanRecord,
  MarketResearchRecord,
  MarketingExperimentRecord,
  OpportunityConversion,
  OpportunityRecord,
  ReportType,
  ResearchLaunchResult,
  UpdateBusinessMonitorInput,
  UpdateCompetitorInput,
  UpdateGrowthPlanInput,
  UpdateMarketingExperimentInput,
  UpdateWorkspaceInput,
} from './types';

const DISCLAIMER =
  'Business intelligence is research evidence and planning support, not a guarantee of commercial outcomes. External actions remain permission-gated.';

function iso(value: Date): string {
  return value.toISOString();
}

function clean(value: string | null | undefined, max = 2_000): string | null {
  const text = value?.trim();
  return text ? text.slice(0, max) : null;
}

function required(value: string, label: string, max = 2_000): string {
  const text = value.trim();
  if (text.length < 2) throw new ValidationError(`${label} is required.`);
  if (text.length > max) throw new ValidationError(`${label} is too long.`);
  return text;
}

function unique(values: readonly string[] | undefined, max = 100): string[] {
  return [...new Set((values ?? []).map((value) => value.trim()).filter(Boolean))].slice(0, max);
}

function businessStatusForResearch(status: string): BusinessResearchStatus {
  switch (status) {
    case 'running':
      return 'running';
    case 'paused':
      return 'paused';
    case 'completed':
      return 'completed';
    case 'needs_review':
      return 'needs_review';
    case 'failed':
      return 'failed';
    case 'blocked':
      return 'blocked';
    case 'cancelled':
    case 'archived':
      return 'cancelled';
    default:
      return 'planned';
  }
}

function confidence(value: BusinessConfidence | undefined): BusinessConfidence {
  return value ?? 'unverified';
}

function evidenceLevel(value: string | undefined): CompetitorRecord['evidenceLevel'] {
  return (value ?? 'unknown') as CompetitorRecord['evidenceLevel'];
}

function toMilestones(input: CreateGrowthPlanInput['milestones']): GrowthMilestone[] {
  return (input ?? []).map((milestone) => ({
    id: crypto.randomUUID(),
    title: required(milestone.title, 'Milestone title', 300),
    dueAt: clean(milestone.dueAt, 40),
    status: milestone.status ?? 'pending',
    verified: milestone.verified === true,
    verificationNote: clean(milestone.verificationNote, 1_000),
  }));
}

function citationsFromResearch(
  detail: Awaited<ReturnType<ReturnType<typeof getResearchService>['get']>>,
): BusinessReportRecord['citations'] {
  if (!detail) return [];
  return detail.sources
    .filter((source) => Boolean(source.url))
    .map((source) => ({
      title: source.title,
      url: source.url ?? '',
      publisher: source.publisher,
      retrievedAt: source.retrievedAt,
    }))
    .slice(0, 100);
}

function evidenceFromResearch(
  detail: Awaited<ReturnType<ReturnType<typeof getResearchService>['get']>>,
): BusinessEvidenceItem[] {
  if (!detail) return [];
  const sourceById = new Map(detail.sources.map((source) => [source.id, source]));
  return detail.evidence.slice(0, 80).map((evidence) => {
    const source = sourceById.get(evidence.sourceId);
    return {
      claim: evidence.claim.slice(0, 1_000),
      sourceUrl: source?.url ?? null,
      sourceTitle: source?.title ?? null,
      researchId: detail.id,
      evidenceId: evidence.id,
    };
  });
}

function reportMarkdown(input: {
  title: string;
  version: number;
  workspace: BusinessWorkspaceRecord;
  reportType: ReportType;
  generatedAt: string;
  executiveSummary: string;
  findings: string[];
  evidence: BusinessEvidenceItem[];
  opportunities: string[];
  risks: string[];
  recommendations: string[];
  experiments: string[];
  unknowns: string[];
  citations: BusinessReportRecord['citations'];
}): string {
  const lines: string[] = [
    `# ${input.title}`,
    '',
    `**Version:** ${input.version}  `,
    `**Report type:** ${REPORT_TYPE_LABELS[input.reportType]}  `,
    `**Business:** ${input.workspace.businessName}  `,
    `**Geography:** ${workspaceGeography(input.workspace)}  `,
    `**Generated:** ${input.generatedAt}`,
    '',
    '## 1. Executive summary',
    input.executiveSummary,
    '',
    '## 2. Research question',
    `What evidence is available to help ${input.workspace.businessName} make a better decision about ${REPORT_TYPE_LABELS[input.reportType].toLowerCase()}?`,
    '',
    '## 3. Findings',
    ...(input.findings.length > 0
      ? input.findings.map((finding) => `- ${finding}`)
      : ['- No source-backed findings are recorded yet.']),
    '',
    '## 4. Evidence and citations',
    ...(input.evidence.length > 0
      ? input.evidence.map(
          (evidence) =>
            `- ${evidence.claim}${evidence.sourceUrl ? ` ([source](${evidence.sourceUrl}))` : ' (source not recorded)'}`,
        )
      : ['- No evidence items are recorded. Do not infer findings from this report.']),
    '',
    ...(input.citations.length > 0
      ? [
          '### Citations',
          ...input.citations.map(
            (citation, index) =>
              `${index + 1}. [${citation.title}](${citation.url})${citation.publisher ? ` — ${citation.publisher}` : ''} (retrieved ${citation.retrievedAt})`,
          ),
        ]
      : ['### Citations', 'No external citations are available for this report.']),
    '',
    '## 5. Comparisons',
    'Comparisons are limited to the competitor and market records stored in this workspace. Missing public data is left unknown rather than estimated.',
    '',
    '## 6. Opportunities',
    ...(input.opportunities.length > 0
      ? input.opportunities.map((opportunity) => `- ${opportunity}`)
      : ['- No opportunities have been recorded.']),
    '',
    '## 7. Risks',
    ...(input.risks.length > 0
      ? input.risks.map((risk) => `- ${risk}`)
      : ['- No specific risks are recorded. Absence of a recorded risk is not proof of safety.']),
    '',
    '## 8. Recommendations',
    ...(input.recommendations.length > 0
      ? input.recommendations.map((recommendation) => `- ${recommendation}`)
      : ['- No evidence-backed recommendation is available yet.']),
    '',
    '## 9. Recommended experiments',
    ...(input.experiments.length > 0
      ? input.experiments.map((experiment) => `- ${experiment}`)
      : ['- Define a validation experiment before committing resources.']),
    '',
    '## 10. Unknowns and limitations',
    ...(input.unknowns.length > 0
      ? input.unknowns.map((unknown) => `- ${unknown}`)
      : ['- Public evidence is incomplete.']),
    '',
    `> ${RESEARCH_EVIDENCE_NOTE}`,
    '',
    `> ${DISCLAIMER}`,
  ];
  return lines.join('\n');
}

export interface BusinessIntelligenceService {
  status(ownerId: string): Promise<BusinessStatus>;
  overview(ownerId: string, workspaceId?: string | null): Promise<BusinessOverview>;
  contextFor(ownerId: string, query: string): Promise<string>;
  createWorkspace(ownerId: string, input: CreateWorkspaceInput): Promise<BusinessWorkspaceRecord>;
  updateWorkspace(
    ownerId: string,
    workspaceId: string,
    input: UpdateWorkspaceInput,
  ): Promise<BusinessWorkspaceRecord>;
  listWorkspaces(ownerId: string): Promise<BusinessWorkspaceRecord[]>;
  getWorkspace(ownerId: string, workspaceId: string): Promise<BusinessWorkspaceRecord | null>;
  createMarketResearch(
    ownerId: string,
    workspaceId: string,
    input: CreateMarketResearchInput,
  ): Promise<ResearchLaunchResult>;
  refreshMarketResearch(
    ownerId: string,
    researchId: string,
  ): Promise<{
    record: MarketResearchRecord;
    research: Awaited<ReturnType<ReturnType<typeof getResearchService>['get']>>;
  }>;
  createCompetitor(
    ownerId: string,
    workspaceId: string,
    input: CreateCompetitorInput,
  ): Promise<CompetitorRecord>;
  updateCompetitor(
    ownerId: string,
    competitorId: string,
    input: UpdateCompetitorInput,
  ): Promise<CompetitorRecord>;
  researchCompetitor(ownerId: string, competitorId: string): Promise<CompetitorResearchLaunch>;
  addObservation(
    ownerId: string,
    competitorId: string,
    input: CreateObservationInput,
  ): Promise<{ observation: CompetitorObservationRecord; duplicate: boolean }>;
  compareCompetitors(
    ownerId: string,
    workspaceId: string,
    competitorIds: string[],
  ): Promise<CompetitorComparison>;
  createCustomerResearch(
    ownerId: string,
    workspaceId: string,
    input: CreateCustomerResearchInput,
  ): Promise<CustomerResearchRecord>;
  createBusinessModel(
    ownerId: string,
    workspaceId: string,
    input: CreateBusinessModelInput,
  ): Promise<BusinessModelRecord>;
  createOpportunity(
    ownerId: string,
    workspaceId: string,
    input: CreateOpportunityInput,
  ): Promise<OpportunityRecord>;
  convertOpportunity(
    ownerId: string,
    opportunityId: string,
    mode: 'plan' | 'monitor',
  ): Promise<OpportunityConversion>;
  createGrowthPlan(
    ownerId: string,
    workspaceId: string,
    input: CreateGrowthPlanInput,
  ): Promise<GrowthPlanRecord>;
  updateGrowthPlan(
    ownerId: string,
    growthPlanId: string,
    input: UpdateGrowthPlanInput,
  ): Promise<GrowthPlanRecord>;
  createExperiment(
    ownerId: string,
    workspaceId: string,
    input: CreateMarketingExperimentInput,
  ): Promise<MarketingExperimentRecord>;
  updateExperiment(
    ownerId: string,
    experimentId: string,
    input: UpdateMarketingExperimentInput,
  ): Promise<MarketingExperimentRecord>;
  generateReport(
    ownerId: string,
    workspaceId: string,
    input: GenerateReportInput,
  ): Promise<BusinessReportRecord>;
  createMonitor(
    ownerId: string,
    workspaceId: string,
    input: CreateBusinessMonitorInput,
  ): Promise<BusinessMonitorRecord>;
  updateMonitor(
    ownerId: string,
    monitorId: string,
    input: UpdateBusinessMonitorInput,
  ): Promise<BusinessMonitorRecord>;
  controlMonitor(
    ownerId: string,
    monitorId: string,
    action: 'pause' | 'resume' | 'archive' | 'refresh',
  ): Promise<BusinessMonitorRecord>;
  getReport(ownerId: string, reportId: string): Promise<BusinessReportRecord | null>;
}

export function createBusinessIntelligenceService(
  options: BusinessIntelligenceServiceOptions = {},
): BusinessIntelligenceService {
  const repository = options.repository ?? getBusinessRepository();
  const research = options.research ?? getResearchService();
  const monitoring = options.monitoring ?? getMonitoringService();
  const now = options.now ?? (() => new Date());
  const bus: WaterflowBus = waterflow;

  function publish(topic: WaterflowTopic, payload: Record<string, unknown>): void {
    void bus.publish(createEnvelope(topic, 'business.intelligence', payload));
  }

  async function workspaceOrThrow(
    ownerId: string,
    workspaceId: string,
  ): Promise<BusinessWorkspaceRecord> {
    const workspace = await repository.getWorkspace(ownerId, workspaceId);
    if (!workspace) throw new NotFoundError('Business workspace not found.');
    return workspace;
  }

  async function competitorOrThrow(
    ownerId: string,
    competitorId: string,
  ): Promise<CompetitorRecord> {
    const competitor = await repository.getCompetitor(ownerId, competitorId);
    if (!competitor) throw new NotFoundError('Competitor not found.');
    return competitor;
  }

  async function opportunityOrThrow(
    ownerId: string,
    opportunityId: string,
  ): Promise<OpportunityRecord> {
    const opportunity = await repository.getOpportunity(ownerId, opportunityId);
    if (!opportunity) throw new NotFoundError('Business opportunity not found.');
    return opportunity;
  }

  async function growthPlanOrThrow(
    ownerId: string,
    growthPlanId: string,
  ): Promise<GrowthPlanRecord> {
    const growthPlan = await repository.getGrowthPlan(ownerId, growthPlanId);
    if (!growthPlan) throw new NotFoundError('Growth plan not found.');
    return growthPlan;
  }

  async function monitorOrThrow(
    ownerId: string,
    monitorId: string,
  ): Promise<BusinessMonitorRecord> {
    const monitor = await repository.getMonitor(ownerId, monitorId);
    if (!monitor) throw new NotFoundError('Business monitor not found.');
    return monitor;
  }

  async function researchStatusView(ownerId: string): Promise<BusinessStatus['research']> {
    try {
      const status = await research.status(ownerId);
      return {
        storageReady: status.storage.state === 'ready',
        providerId: status.searchProvider.id,
        configured: status.searchProvider.configured,
        verified: status.searchProvider.verified,
        available: status.searchProvider.available,
        detail: status.searchProvider.detail,
      };
    } catch (error) {
      logger.warn('business.research_status_failed', { error });
      return {
        storageReady: false,
        providerId: null,
        configured: false,
        verified: false,
        available: false,
        detail: 'Research provider status could not be read. No external search is assumed.',
      };
    }
  }

  async function status(ownerId: string): Promise<BusinessStatus> {
    const [counts, researchView] = await Promise.all([
      repository.counts(ownerId),
      researchStatusView(ownerId),
    ]);
    return {
      storage: {
        state: 'ready',
        detail: 'Business intelligence records are stored in the owner-scoped database.',
      },
      research: researchView,
      ...counts,
      detail: researchView.available
        ? 'Business intelligence is ready. External research uses the existing verified search provider.'
        : 'Business intelligence records are available, but external research is not verified. Findings cannot be generated without evidence.',
    };
  }

  async function overview(ownerId: string, workspaceId?: string | null): Promise<BusinessOverview> {
    const workspaces = await repository.listWorkspaces(ownerId);
    const workspace = workspaceId
      ? (workspaces.find((entry) => entry.id === workspaceId) ?? null)
      : (workspaces[0] ?? null);
    if (!workspace) {
      return {
        workspace: null,
        workspaces,
        marketResearch: [],
        competitors: [],
        customerResearch: [],
        businessModels: [],
        opportunities: [],
        growthPlans: [],
        experiments: [],
        reports: [],
        monitors: [],
        status: await status(ownerId),
      };
    }
    const [
      marketResearch,
      competitors,
      customerResearch,
      businessModels,
      opportunities,
      growthPlans,
      experiments,
      reports,
      monitors,
      statusValue,
    ] = await Promise.all([
      repository.listMarketResearch(ownerId, workspace.id),
      repository.listCompetitors(ownerId, workspace.id),
      repository.listCustomerResearch(ownerId, workspace.id),
      repository.listBusinessModels(ownerId, workspace.id),
      repository.listOpportunities(ownerId, workspace.id),
      repository.listGrowthPlans(ownerId, workspace.id),
      repository.listExperiments(ownerId, workspace.id),
      repository.listReports(ownerId, workspace.id),
      repository.listMonitors(ownerId, workspace.id),
      status(ownerId),
    ]);
    return {
      workspace,
      workspaces,
      marketResearch,
      competitors,
      customerResearch,
      businessModels,
      opportunities,
      growthPlans,
      experiments,
      reports,
      monitors,
      status: statusValue,
    };
  }

  async function contextFor(ownerId: string, query: string): Promise<string> {
    const data = await overview(ownerId);
    if (!data.workspace) return '';
    const terms = query
      .toLowerCase()
      .split(/\s+/)
      .map((term) => term.replace(/[^a-z0-9]/g, ''))
      .filter((term) => term.length >= 3)
      .slice(0, 12);
    const matches = (value: string | null | undefined): boolean => {
      if (terms.length === 0) return true;
      const text = value?.toLowerCase() ?? '';
      return terms.some((term) => text.includes(term));
    };
    const sections = [
      'BUSINESS INTELLIGENCE CONTEXT',
      RESEARCH_EVIDENCE_NOTE,
      `Workspace: ${data.workspace.name} (${data.workspace.businessName}); industry=${data.workspace.industry ?? 'unknown'}; geography=${workspaceGeography(data.workspace)}; stage=${data.workspace.stage}.`,
      `External research status: ${data.status.research.available ? 'available' : 'unavailable'} — ${data.status.research.detail}`,
    ];
    const competitors = data.competitors
      .filter((competitor) =>
        matches(`${competitor.name} ${competitor.industry ?? ''} ${competitor.positioning ?? ''}`),
      )
      .slice(0, 8)
      .map(
        (competitor) =>
          `- Competitor ${competitor.name}: evidence=${EVIDENCE_LEVEL_LABELS[competitor.evidenceLevel]}; positioning=${competitor.positioning ?? 'unknown'}; pricing=${competitor.pricingSummary ?? 'unknown'}; researchId=${competitor.researchId ?? 'none'}`,
      );
    const opportunities = data.opportunities
      .filter((opportunity) =>
        matches(`${opportunity.title} ${opportunity.description} ${opportunity.market ?? ''}`),
      )
      .slice(0, 8)
      .map(
        (opportunity) =>
          `- Opportunity ${opportunity.title}: ${OPPORTUNITY_LABELS[opportunity.opportunityType]}; validation priority=${opportunity.validationPriority}; confidence=${CONFIDENCE_LABELS[opportunity.confidence]}; evidence items=${opportunity.evidence.length}; validation=${opportunity.validationExperiment}`,
      );
    const customers = data.customerResearch
      .filter((customer) => matches(`${customer.segmentName} ${customer.problemStatement}`))
      .slice(0, 6)
      .map(
        (customer) =>
          `- Customer hypothesis ${customer.segmentName}: ${customer.problemStatement}; evidence=${EVIDENCE_LEVEL_LABELS[customer.evidenceLevel]}; observed=${customer.observedEvidence.length}; inferred=${customer.inferredCharacteristics.length}`,
      );
    if (competitors.length > 0) sections.push('COMPETITORS', ...competitors);
    if (opportunities.length > 0) sections.push('OPPORTUNITIES', ...opportunities);
    if (customers.length > 0) sections.push('CUSTOMER HYPOTHESES', ...customers);
    if (sections.length <= 4) {
      sections.push('No matching business records were found. Do not invent business findings.');
    }
    return sections.join('\n').slice(0, 8_000);
  }

  async function createWorkspace(
    ownerId: string,
    input: CreateWorkspaceInput,
  ): Promise<BusinessWorkspaceRecord> {
    const at = iso(now());
    const record: BusinessWorkspaceRecord = {
      id: crypto.randomUUID(),
      ownerId,
      name: required(input.name, 'Workspace name', 120),
      businessName: required(input.businessName, 'Business name', 200),
      description: clean(input.description, 4_000) ?? '',
      industry: clean(input.industry, 200),
      geography: clean(input.geography, 200) ?? 'Nigeria',
      stage: input.stage ?? 'idea',
      targetCustomer: clean(input.targetCustomer, 500),
      businessModel: clean(input.businessModel, 200),
      websiteUrl: clean(input.websiteUrl, 500),
      currency: clean(input.currency, 10) ?? 'NGN',
      objectives: unique(input.objectives),
      constraints: unique(input.constraints),
      archivedAt: null,
      createdAt: at,
      updatedAt: at,
    };
    try {
      const created = await repository.createWorkspace(record);
      publish(WATERFLOW_TOPICS.businessWorkspaceCreated, { workspaceId: created.id });
      return created;
    } catch (error) {
      if (error instanceof Error && /UNIQUE|constraint/i.test(error.message)) {
        throw new ConflictError('A workspace with this name already exists.');
      }
      throw error;
    }
  }

  async function updateWorkspace(
    ownerId: string,
    workspaceId: string,
    input: UpdateWorkspaceInput,
  ): Promise<BusinessWorkspaceRecord> {
    await workspaceOrThrow(ownerId, workspaceId);
    const updated = await repository.updateWorkspace(ownerId, workspaceId, {
      ...(input.name !== undefined ? { name: required(input.name, 'Workspace name', 120) } : {}),
      ...(input.businessName !== undefined
        ? { businessName: required(input.businessName, 'Business name', 200) }
        : {}),
      ...(input.description !== undefined
        ? { description: clean(input.description, 4_000) ?? '' }
        : {}),
      ...(input.industry !== undefined ? { industry: clean(input.industry, 200) } : {}),
      ...(input.geography !== undefined
        ? { geography: clean(input.geography, 200) ?? 'Nigeria' }
        : {}),
      ...(input.stage !== undefined ? { stage: input.stage } : {}),
      ...(input.targetCustomer !== undefined
        ? { targetCustomer: clean(input.targetCustomer, 500) }
        : {}),
      ...(input.businessModel !== undefined
        ? { businessModel: clean(input.businessModel, 200) }
        : {}),
      ...(input.websiteUrl !== undefined ? { websiteUrl: clean(input.websiteUrl, 500) } : {}),
      ...(input.currency !== undefined ? { currency: clean(input.currency, 10) ?? 'NGN' } : {}),
      ...(input.objectives !== undefined ? { objectives: unique(input.objectives) } : {}),
      ...(input.constraints !== undefined ? { constraints: unique(input.constraints) } : {}),
    });
    publish(WATERFLOW_TOPICS.businessWorkspaceUpdated, { workspaceId: updated.id });
    return updated;
  }

  async function createMarketResearch(
    ownerId: string,
    workspaceId: string,
    input: CreateMarketResearchInput,
  ): Promise<ResearchLaunchResult> {
    const workspace = await workspaceOrThrow(ownerId, workspaceId);
    const at = iso(now());
    const objective = clean(input.objective, 2_000) ?? researchObjectiveForMarket(input, workspace);
    const record: MarketResearchRecord = {
      id: crypto.randomUUID(),
      ownerId,
      workspaceId,
      title:
        clean(input.title, 200) ??
        `${MARKET_RESEARCH_LABELS[input.researchKind]} — ${clean(input.country) ?? workspaceGeography(workspace)}`,
      researchKind: input.researchKind,
      industry: clean(input.industry, 200) ?? workspace.industry,
      country: clean(input.country, 200),
      region: clean(input.region, 200),
      customerSegment: clean(input.customerSegment, 500),
      productCategory: clean(input.productCategory, 200),
      businessModel: clean(input.businessModel, 200),
      problem: clean(input.problem, 1_000),
      objective,
      status: 'planned',
      researchId: null,
      errorDetail: null,
      lastSyncedAt: null,
      createdAt: at,
      updatedAt: at,
    };
    await repository.createMarketResearch(record);
    publish(WATERFLOW_TOPICS.businessMarketResearchCreated, {
      workspaceId,
      marketResearchId: record.id,
      researchKind: record.researchKind,
    });
    try {
      const project = await research.create(ownerId, {
        title: record.title,
        objective,
        idempotencyKey: `business-market:${record.id}:v1`,
      });
      const started = await research.start(ownerId, project.id);
      const updated = await repository.updateMarketResearch(ownerId, record.id, {
        researchId: project.id,
        status: businessStatusForResearch(started.status),
        lastSyncedAt: iso(now()),
        errorDetail: null,
      });
      publish(WATERFLOW_TOPICS.businessMarketResearchLaunched, {
        workspaceId,
        marketResearchId: record.id,
        researchId: project.id,
      });
      return {
        record: updated,
        research: started,
        limitation: started.status === 'blocked' ? started.errorDetail : null,
      };
    } catch (error) {
      const detail =
        error instanceof Error ? error.message.slice(0, 500) : 'Research could not be launched.';
      const updated = await repository.updateMarketResearch(ownerId, record.id, {
        status: 'failed',
        errorDetail: detail,
        lastSyncedAt: iso(now()),
      });
      logger.warn('business.market_research_launch_failed', { marketResearchId: record.id, error });
      return { record: updated, research: null, limitation: detail };
    }
  }

  async function refreshMarketResearch(
    ownerId: string,
    marketResearchId: string,
  ): Promise<{
    record: MarketResearchRecord;
    research: Awaited<ReturnType<ReturnType<typeof getResearchService>['get']>>;
  }> {
    const record = await repository.getMarketResearch(ownerId, marketResearchId);
    if (!record) throw new NotFoundError('Market research record not found.');
    if (!record.researchId) {
      return { record, research: null };
    }
    const detail = await research.get(ownerId, record.researchId);
    if (!detail) {
      const updated = await repository.updateMarketResearch(ownerId, record.id, {
        status: 'failed',
        errorDetail: 'The linked research project no longer exists.',
        lastSyncedAt: iso(now()),
      });
      return { record: updated, research: null };
    }
    const updated = await repository.updateMarketResearch(ownerId, record.id, {
      status: businessStatusForResearch(detail.status),
      errorDetail: detail.errorDetail,
      lastSyncedAt: iso(now()),
    });
    return { record: updated, research: detail };
  }

  async function createCompetitor(
    ownerId: string,
    workspaceId: string,
    input: CreateCompetitorInput,
  ): Promise<CompetitorRecord> {
    await workspaceOrThrow(ownerId, workspaceId);
    const at = iso(now());
    const record: CompetitorRecord = {
      id: crypto.randomUUID(),
      ownerId,
      workspaceId,
      name: required(input.name, 'Competitor name', 200),
      websiteUrl: clean(input.websiteUrl, 500),
      industry: clean(input.industry, 200),
      geography: clean(input.geography, 200),
      products: unique(input.products),
      customerSegments: unique(input.customerSegments),
      pricingSummary: clean(input.pricingSummary, 2_000),
      positioning: clean(input.positioning, 2_000),
      businessModel: clean(input.businessModel, 500),
      strengths: unique(input.strengths),
      weaknesses: unique(input.weaknesses),
      risks: unique(input.risks),
      evidenceLevel: evidenceLevel(input.evidenceLevel),
      sourceUrl: clean(input.sourceUrl, 500),
      researchId: null,
      lastCheckedAt: null,
      archivedAt: null,
      createdAt: at,
      updatedAt: at,
    };
    try {
      const created = await repository.createCompetitor(record);
      publish(WATERFLOW_TOPICS.businessCompetitorCreated, {
        workspaceId,
        competitorId: created.id,
      });
      return created;
    } catch (error) {
      if (error instanceof Error && /UNIQUE|constraint/i.test(error.message)) {
        throw new ConflictError('This competitor is already recorded in the workspace.');
      }
      throw error;
    }
  }

  async function updateCompetitor(
    ownerId: string,
    competitorId: string,
    input: UpdateCompetitorInput,
  ): Promise<CompetitorRecord> {
    await competitorOrThrow(ownerId, competitorId);
    const updated = await repository.updateCompetitor(ownerId, competitorId, {
      ...(input.name !== undefined ? { name: required(input.name, 'Competitor name', 200) } : {}),
      ...(input.websiteUrl !== undefined ? { websiteUrl: clean(input.websiteUrl, 500) } : {}),
      ...(input.industry !== undefined ? { industry: clean(input.industry, 200) } : {}),
      ...(input.geography !== undefined ? { geography: clean(input.geography, 200) } : {}),
      ...(input.products !== undefined ? { products: unique(input.products) } : {}),
      ...(input.customerSegments !== undefined
        ? { customerSegments: unique(input.customerSegments) }
        : {}),
      ...(input.pricingSummary !== undefined
        ? { pricingSummary: clean(input.pricingSummary, 2_000) }
        : {}),
      ...(input.positioning !== undefined ? { positioning: clean(input.positioning, 2_000) } : {}),
      ...(input.businessModel !== undefined
        ? { businessModel: clean(input.businessModel, 500) }
        : {}),
      ...(input.strengths !== undefined ? { strengths: unique(input.strengths) } : {}),
      ...(input.weaknesses !== undefined ? { weaknesses: unique(input.weaknesses) } : {}),
      ...(input.risks !== undefined ? { risks: unique(input.risks) } : {}),
      ...(input.evidenceLevel !== undefined ? { evidenceLevel: input.evidenceLevel } : {}),
      ...(input.sourceUrl !== undefined ? { sourceUrl: clean(input.sourceUrl, 500) } : {}),
      ...(input.archived !== undefined ? { archivedAt: input.archived ? iso(now()) : null } : {}),
    });
    publish(WATERFLOW_TOPICS.businessCompetitorUpdated, {
      competitorId: updated.id,
      archived: Boolean(updated.archivedAt),
    });
    return updated;
  }

  async function researchCompetitor(
    ownerId: string,
    competitorId: string,
  ): Promise<CompetitorResearchLaunch> {
    const competitor = await competitorOrThrow(ownerId, competitorId);
    const workspace = await workspaceOrThrow(ownerId, competitor.workspaceId);
    const objective = researchObjectiveForCompetitor(competitor.name, workspace);
    try {
      const project = await research.create(ownerId, {
        title: `Competitor profile — ${competitor.name}`,
        objective,
        idempotencyKey: `business-competitor:${competitor.id}:${iso(now()).slice(0, 13)}`,
      });
      const started = await research.start(ownerId, project.id);
      const updated = await repository.updateCompetitor(ownerId, competitor.id, {
        researchId: project.id,
        lastCheckedAt: iso(now()),
      });
      publish(WATERFLOW_TOPICS.businessCompetitorResearchLaunched, {
        competitorId: competitor.id,
        researchId: project.id,
      });
      return {
        competitor: updated,
        research: started,
        limitation: started.status === 'blocked' ? started.errorDetail : null,
      };
    } catch (error) {
      const detail =
        error instanceof Error ? error.message.slice(0, 500) : 'Competitor research failed.';
      logger.warn('business.competitor_research_failed', { competitorId, error });
      return { competitor, research: null, limitation: detail };
    }
  }

  async function addObservation(
    ownerId: string,
    competitorId: string,
    input: CreateObservationInput,
  ): Promise<{ observation: CompetitorObservationRecord; duplicate: boolean }> {
    await competitorOrThrow(ownerId, competitorId);
    const title = required(input.title, 'Observation title', 300);
    const summary = required(input.summary, 'Observation summary', 4_000);
    const at = iso(now());
    const record: CompetitorObservationRecord = {
      id: crypto.randomUUID(),
      ownerId,
      competitorId,
      observationType: input.observationType,
      title,
      summary,
      sourceUrl: clean(input.sourceUrl, 500),
      sourceTitle: clean(input.sourceTitle, 300),
      observedAt: clean(input.observedAt, 40) ?? at,
      evidenceLevel: evidenceLevel(input.evidenceLevel),
      researchId: null,
      fingerprint: fingerprintForObservation({
        title,
        sourceUrl: input.sourceUrl,
        summary,
      }),
      createdAt: at,
    };
    const result = await repository.createObservation(record);
    if (result.created) {
      publish(WATERFLOW_TOPICS.businessCompetitorObservationCreated, {
        competitorId,
        observationId: result.record.id,
        observationType: result.record.observationType,
      });
    }
    return { observation: result.record, duplicate: !result.created };
  }

  async function compareCompetitors(
    ownerId: string,
    workspaceId: string,
    competitorIds: string[],
  ): Promise<CompetitorComparison> {
    await workspaceOrThrow(ownerId, workspaceId);
    const ids = [...new Set(competitorIds)].slice(0, 6);
    if (ids.length < 2) throw new ValidationError('Select at least two competitors to compare.');
    const rows = [];
    const sources: CompetitorComparison['sources'] = [];
    const unknowns: string[] = [];
    for (const id of ids) {
      const competitor = await competitorOrThrow(ownerId, id);
      if (competitor.workspaceId !== workspaceId) {
        throw new ValidationError('All competitors must belong to the selected workspace.');
      }
      const observations = await repository.listObservations(ownerId, id);
      rows.push({
        competitorId: competitor.id,
        name: competitor.name,
        websiteUrl: competitor.websiteUrl,
        industry: competitor.industry,
        geography: competitor.geography,
        positioning: competitor.positioning,
        pricingSummary: competitor.pricingSummary,
        businessModel: competitor.businessModel,
        products: competitor.products,
        customerSegments: competitor.customerSegments,
        strengths: competitor.strengths,
        weaknesses: competitor.weaknesses,
        risks: competitor.risks,
        evidenceLevel: competitor.evidenceLevel,
        observationCount: observations.length,
        latestObservationAt: observations[0]?.observedAt ?? null,
        researchId: competitor.researchId,
      });
      if (!competitor.pricingSummary)
        unknowns.push(`Public pricing was not recorded for ${competitor.name}.`);
      if (!competitor.websiteUrl)
        unknowns.push(`An official website was not recorded for ${competitor.name}.`);
      if (competitor.evidenceLevel === 'estimate' || competitor.evidenceLevel === 'hypothesis') {
        unknowns.push(
          `${competitor.name} includes ${EVIDENCE_LEVEL_LABELS[competitor.evidenceLevel].toLowerCase()} information that needs validation.`,
        );
      }
      if (competitor.researchId) {
        const detail = await research.get(ownerId, competitor.researchId);
        if (detail) {
          for (const source of detail.sources) {
            if (source.url) {
              sources.push({
                title: source.title,
                url: source.url,
                competitorId: competitor.id,
                researchId: detail.id,
              });
            }
          }
        }
      } else {
        unknowns.push(`No linked research project exists for ${competitor.name}.`);
      }
    }
    return {
      workspaceId,
      competitors: rows,
      sources: sources.slice(0, 100),
      unknowns: unique(unknowns, 50),
      disclaimer:
        'Comparison uses only stored public evidence. Missing data is left unknown; private financial performance and market share are not inferred.',
      generatedAt: iso(now()),
    };
  }

  async function createCustomerResearch(
    ownerId: string,
    workspaceId: string,
    input: CreateCustomerResearchInput,
  ): Promise<CustomerResearchRecord> {
    await workspaceOrThrow(ownerId, workspaceId);
    const observedEvidence = input.observedEvidence ?? [];
    const level = input.evidenceLevel ?? 'hypothesis';
    if (level === 'verified' && observedEvidence.length === 0) {
      throw new ValidationError(
        'Verified customer research requires at least one authorised evidence item. Do not label a hypothesis as verified.',
      );
    }
    const at = iso(now());
    const record: CustomerResearchRecord = {
      id: crypto.randomUUID(),
      ownerId,
      workspaceId,
      segmentName: required(input.segmentName, 'Customer segment', 300),
      geography: clean(input.geography, 200),
      problemStatement: required(input.problemStatement, 'Problem statement', 2_000),
      observedEvidence,
      inferredCharacteristics: unique(input.inferredCharacteristics),
      persona: input.persona ?? {},
      evidenceLevel: level,
      confidence: confidence(input.confidence),
      status: level === 'verified' ? 'validated' : 'hypothesis',
      researchId: clean(input.researchId, 100),
      createdAt: at,
      updatedAt: at,
    };
    const created = await repository.createCustomerResearch(record);
    publish(WATERFLOW_TOPICS.businessCustomerResearchCreated, {
      workspaceId,
      customerResearchId: created.id,
      evidenceLevel: created.evidenceLevel,
    });
    return created;
  }

  async function createBusinessModel(
    ownerId: string,
    workspaceId: string,
    input: CreateBusinessModelInput,
  ): Promise<BusinessModelRecord> {
    await workspaceOrThrow(ownerId, workspaceId);
    const at = iso(now());
    const record: BusinessModelRecord = {
      id: crypto.randomUUID(),
      ownerId,
      workspaceId,
      name: required(input.name, 'Business model name', 200),
      modelType: input.modelType,
      description: clean(input.description, 4_000) ?? '',
      revenueSources: unique(input.revenueSources),
      costStructure: unique(input.costStructure),
      distribution: clean(input.distribution, 2_000),
      customerAcquisition: clean(input.customerAcquisition, 2_000),
      retention: clean(input.retention, 2_000),
      operationalRequirements: unique(input.operationalRequirements),
      advantages: unique(input.advantages),
      scalabilityConstraints: unique(input.scalabilityConstraints),
      risks: unique(input.risks),
      assumptions: unique(input.assumptions),
      scenarios: unique(input.scenarios),
      evidenceLevel: evidenceLevel(input.evidenceLevel),
      researchId: clean(input.researchId, 100),
      createdAt: at,
      updatedAt: at,
    };
    const created = await repository.createBusinessModel(record);
    publish(WATERFLOW_TOPICS.businessModelCreated, {
      workspaceId,
      businessModelId: created.id,
      modelType: created.modelType,
    });
    return created;
  }

  async function createOpportunity(
    ownerId: string,
    workspaceId: string,
    input: CreateOpportunityInput,
  ): Promise<OpportunityRecord> {
    await workspaceOrThrow(ownerId, workspaceId);
    const evidence = input.evidence ?? [];
    const difficulty = input.difficulty ?? 'medium';
    const confidenceValue = confidence(input.confidence);
    const validationExperiment = required(
      input.validationExperiment,
      'Validation experiment',
      2_000,
    );
    const priority = opportunityPriority({
      confidence: confidenceValue,
      difficulty,
      evidenceCount: evidence.length,
      hasValidationExperiment: validationExperiment.length > 0,
    });
    const at = iso(now());
    const record: OpportunityRecord = {
      id: crypto.randomUUID(),
      ownerId,
      workspaceId,
      title: required(input.title, 'Opportunity title', 300),
      description: required(input.description, 'Opportunity description', 4_000),
      opportunityType: input.opportunityType,
      market: clean(input.market, 500),
      customer: clean(input.customer, 500),
      competitiveContext: clean(input.competitiveContext, 2_000),
      evidence,
      difficulty,
      resources: unique(input.resources),
      risks: unique(input.risks),
      validationExperiment,
      confidence: confidenceValue,
      validationPriority: priority.priority,
      status: 'saved',
      convertedPlanId: null,
      convertedMonitorId: null,
      researchId: clean(input.researchId, 100),
      createdAt: at,
      updatedAt: at,
    };
    const created = await repository.createOpportunity(record);
    publish(WATERFLOW_TOPICS.businessOpportunitySaved, {
      workspaceId,
      opportunityId: created.id,
      validationPriority: created.validationPriority,
    });
    return created;
  }

  async function convertOpportunity(
    ownerId: string,
    opportunityId: string,
    mode: 'plan' | 'monitor',
  ): Promise<OpportunityConversion> {
    const opportunity = await opportunityOrThrow(ownerId, opportunityId);
    const workspace = await workspaceOrThrow(ownerId, opportunity.workspaceId);
    if (mode === 'monitor') {
      try {
        const monitor = await createMonitor(ownerId, workspace.id, {
          name: `Validate: ${opportunity.title}`.slice(0, 200),
          monitorType: 'market_trends',
          target: opportunity.market ?? opportunity.title,
          objective: opportunity.validationExperiment,
          cadence: 'manual',
        });
        const updated = await repository.updateOpportunity(ownerId, opportunity.id, {
          status: 'converted',
          convertedMonitorId: monitor.id,
        });
        return {
          opportunityId: opportunity.id,
          status: updated.status,
          converted: true,
          planId: null,
          monitorId: monitor.id,
          detail: 'The validation experiment was converted into a research monitor.',
          planningBlocked: null,
        };
      } catch (error) {
        return {
          opportunityId: opportunity.id,
          status: opportunity.status,
          converted: false,
          planId: null,
          monitorId: null,
          detail:
            error instanceof Error
              ? error.message.slice(0, 500)
              : 'The validation monitor could not be created.',
          planningBlocked: null,
        };
      }
    }

    try {
      const planning =
        options.planning ??
        (await import('@/lib/modules/planning').then((module) => module.getPlanningService()));
      if (!planning) throw new ConflictError('Planning is not available.');
      const result = await planning.createPlan(ownerId, {
        request: [
          `Create a bounded validation plan for this business opportunity: ${opportunity.title}.`,
          opportunity.description,
          `Target market: ${opportunity.market ?? workspaceGeography(workspace)}.`,
          `Target customer: ${opportunity.customer ?? workspace.targetCustomer ?? 'unknown'}.`,
          `Validation experiment: ${opportunity.validationExperiment}.`,
          `Evidence items: ${opportunity.evidence.length}. Do not treat unverified evidence as proof.`,
          'The plan must not execute external actions without exact owner approval.',
        ].join('\n'),
        idempotencyKey: `business-opportunity:${opportunity.id}:plan:v1`,
      });
      if (!result.plan) {
        return {
          opportunityId: opportunity.id,
          status: opportunity.status,
          converted: false,
          planId: null,
          monitorId: null,
          detail:
            result.clarification ??
            result.planningBlocked?.detail ??
            'Planning did not produce a plan.',
          planningBlocked: result.planningBlocked?.code ?? null,
        };
      }
      const updated = await repository.updateOpportunity(ownerId, opportunity.id, {
        status: 'converted',
        convertedPlanId: result.plan.id,
      });
      publish(WATERFLOW_TOPICS.businessOpportunityConverted, {
        opportunityId: opportunity.id,
        planId: result.plan.id,
      });
      return {
        opportunityId: opportunity.id,
        status: updated.status,
        converted: true,
        planId: result.plan.id,
        monitorId: null,
        detail: 'The opportunity was converted into a planning task set for owner review.',
        planningBlocked: null,
      };
    } catch (error) {
      return {
        opportunityId: opportunity.id,
        status: opportunity.status,
        converted: false,
        planId: null,
        monitorId: null,
        detail:
          error instanceof Error
            ? error.message.slice(0, 500)
            : 'The planning system could not create a task set.',
        planningBlocked: null,
      };
    }
  }

  async function createGrowthPlan(
    ownerId: string,
    workspaceId: string,
    input: CreateGrowthPlanInput,
  ): Promise<GrowthPlanRecord> {
    await workspaceOrThrow(ownerId, workspaceId);
    const milestonesValue = toMilestones(input.milestones);
    if (milestonesValue.length === 0) {
      throw new ValidationError('A growth plan requires at least one measurable milestone.');
    }
    const at = iso(now());
    const record: GrowthPlanRecord = {
      id: crypto.randomUUID(),
      ownerId,
      workspaceId,
      title: required(input.title, 'Growth plan title', 300),
      objective: required(input.objective, 'Growth objective', 2_000),
      horizon: input.horizon,
      status: 'draft',
      baseline: unique(input.baseline),
      targets: unique(input.targets),
      initiatives: unique(input.initiatives),
      milestones: milestonesValue,
      dependencies: unique(input.dependencies),
      resources: unique(input.resources),
      risks: unique(input.risks),
      measurementMethods: unique(input.measurementMethods),
      reviewSchedule: clean(input.reviewSchedule, 200),
      reviewDueAt: clean(input.reviewDueAt, 40),
      planId: null,
      progress: milestoneProgress(milestonesValue),
      verifiedResult: null,
      completedAt: null,
      createdAt: at,
      updatedAt: at,
    };
    const created = await repository.createGrowthPlan(record);
    publish(WATERFLOW_TOPICS.businessGrowthPlanCreated, {
      workspaceId,
      growthPlanId: created.id,
      horizon: created.horizon,
    });
    return created;
  }

  async function growthProgress(plan: GrowthPlanRecord): Promise<number> {
    const milestoneValue = milestoneProgress(plan.milestones);
    if (!plan.planId) return milestoneValue;
    try {
      const planning =
        options.planning ??
        (await import('@/lib/modules/planning').then((module) => module.getPlanningService()));
      if (!planning) return milestoneValue;
      const linked = await planning.getPlan(plan.ownerId, plan.planId);
      if (!linked || linked.tasks.length === 0) return milestoneValue;
      const completed = linked.tasks.filter((task) => task.status === 'completed').length;
      const taskValue = Math.round((completed / linked.tasks.length) * 100);
      return Math.round(milestoneValue * 0.6 + taskValue * 0.4);
    } catch {
      return milestoneValue;
    }
  }

  async function updateGrowthPlan(
    ownerId: string,
    growthPlanId: string,
    input: UpdateGrowthPlanInput,
  ): Promise<GrowthPlanRecord> {
    const existing = await growthPlanOrThrow(ownerId, growthPlanId);
    const milestonesValue =
      input.milestones !== undefined ? toMilestones(input.milestones) : existing.milestones;
    if (input.status === 'completed') {
      if (milestonesValue.length === 0) {
        throw new ValidationError('A growth plan cannot be completed without milestones.');
      }
      if (
        milestonesValue.some((milestone) => milestone.status !== 'completed' || !milestone.verified)
      ) {
        throw new ValidationError(
          'Every milestone must be completed and verified before the growth plan can be marked complete.',
        );
      }
      if (!clean(input.verifiedResult ?? existing.verifiedResult, 4_000)) {
        throw new ValidationError(
          'Record a verified result before marking the growth plan complete.',
        );
      }
    }
    const progress = await growthProgress({
      ...existing,
      ...input,
      milestones: milestonesValue,
    });
    const updated = await repository.updateGrowthPlan(ownerId, growthPlanId, {
      ...(input.title !== undefined
        ? { title: required(input.title, 'Growth plan title', 300) }
        : {}),
      ...(input.objective !== undefined
        ? { objective: required(input.objective, 'Growth objective', 2_000) }
        : {}),
      ...(input.horizon !== undefined ? { horizon: input.horizon } : {}),
      ...(input.status !== undefined ? { status: input.status } : {}),
      ...(input.baseline !== undefined ? { baseline: unique(input.baseline) } : {}),
      ...(input.targets !== undefined ? { targets: unique(input.targets) } : {}),
      ...(input.initiatives !== undefined ? { initiatives: unique(input.initiatives) } : {}),
      ...(input.milestones !== undefined ? { milestones: milestonesValue } : {}),
      ...(input.dependencies !== undefined ? { dependencies: unique(input.dependencies) } : {}),
      ...(input.resources !== undefined ? { resources: unique(input.resources) } : {}),
      ...(input.risks !== undefined ? { risks: unique(input.risks) } : {}),
      ...(input.measurementMethods !== undefined
        ? { measurementMethods: unique(input.measurementMethods) }
        : {}),
      ...(input.reviewSchedule !== undefined
        ? { reviewSchedule: clean(input.reviewSchedule, 200) }
        : {}),
      ...(input.reviewDueAt !== undefined ? { reviewDueAt: clean(input.reviewDueAt, 40) } : {}),
      ...(input.planId !== undefined ? { planId: clean(input.planId, 100) } : {}),
      ...(input.verifiedResult !== undefined
        ? { verifiedResult: clean(input.verifiedResult, 4_000) }
        : {}),
      progress,
      ...(input.status === 'completed'
        ? { completedAt: iso(now()) }
        : input.status !== undefined
          ? { completedAt: null }
          : {}),
    });
    publish(WATERFLOW_TOPICS.businessGrowthPlanUpdated, {
      growthPlanId: updated.id,
      status: updated.status,
      progress: updated.progress,
    });
    return updated;
  }

  async function createExperiment(
    ownerId: string,
    workspaceId: string,
    input: CreateMarketingExperimentInput,
  ): Promise<MarketingExperimentRecord> {
    await workspaceOrThrow(ownerId, workspaceId);
    if (input.growthPlanId) await growthPlanOrThrow(ownerId, input.growthPlanId);
    const at = iso(now());
    const record: MarketingExperimentRecord = {
      id: crypto.randomUUID(),
      ownerId,
      workspaceId,
      growthPlanId: input.growthPlanId ?? null,
      title: required(input.title, 'Experiment title', 300),
      hypothesis: required(input.hypothesis, 'Experiment hypothesis', 2_000),
      targetAudience: required(input.targetAudience, 'Target audience', 500),
      channel: required(input.channel, 'Marketing channel', 200),
      activity: required(input.activity, 'Experiment activity', 2_000),
      resources: unique(input.resources),
      successMetric: required(input.successMetric, 'Success metric', 500),
      measurementPeriod: required(input.measurementPeriod, 'Measurement period', 200),
      risks: unique(input.risks),
      evidence: input.evidence ?? [],
      status: 'planned',
      resultSummary: null,
      resultVerified: false,
      startedAt: null,
      completedAt: null,
      createdAt: at,
      updatedAt: at,
    };
    const created = await repository.createExperiment(record);
    publish(WATERFLOW_TOPICS.businessMarketingExperimentCreated, {
      workspaceId,
      experimentId: created.id,
      channel: created.channel,
    });
    return created;
  }

  async function updateExperiment(
    ownerId: string,
    experimentId: string,
    input: UpdateMarketingExperimentInput,
  ): Promise<MarketingExperimentRecord> {
    const existing = await repository.getExperiment(ownerId, experimentId);
    if (!existing) throw new NotFoundError('Marketing experiment not found.');
    const resultSummary =
      input.resultSummary !== undefined
        ? clean(input.resultSummary, 4_000)
        : existing.resultSummary;
    const resultVerified = input.resultVerified ?? existing.resultVerified;
    if (input.status === 'completed' && (!resultSummary || !resultVerified)) {
      throw new ValidationError(
        'A completed experiment requires a recorded result and verified measurement. Planning is not execution.',
      );
    }
    if (resultVerified && !resultSummary) {
      throw new ValidationError('A verified result requires a result summary.');
    }
    const at = iso(now());
    const updated = await repository.updateExperiment(ownerId, experimentId, {
      ...(input.status !== undefined ? { status: input.status } : {}),
      ...(input.resultSummary !== undefined ? { resultSummary } : {}),
      ...(input.resultVerified !== undefined ? { resultVerified } : {}),
      ...(input.status === 'running' && !existing.startedAt ? { startedAt: at } : {}),
      ...(input.status === 'completed' ? { completedAt: at } : {}),
    });
    publish(WATERFLOW_TOPICS.businessMarketingExperimentUpdated, {
      experimentId: updated.id,
      status: updated.status,
    });
    return updated;
  }

  async function generateReport(
    ownerId: string,
    workspaceId: string,
    input: GenerateReportInput,
  ): Promise<BusinessReportRecord> {
    const workspace = await workspaceOrThrow(ownerId, workspaceId);
    const [
      marketResearch,
      competitors,
      customers,
      models,
      opportunities,
      experiments,
      growthPlans,
    ] = await Promise.all([
      repository.listMarketResearch(ownerId, workspaceId),
      repository.listCompetitors(ownerId, workspaceId),
      repository.listCustomerResearch(ownerId, workspaceId),
      repository.listBusinessModels(ownerId, workspaceId),
      repository.listOpportunities(ownerId, workspaceId),
      repository.listExperiments(ownerId, workspaceId),
      repository.listGrowthPlans(ownerId, workspaceId),
    ]);
    const linkedResearch =
      (input.researchId ? await research.get(ownerId, input.researchId) : null) ??
      (marketResearch.find((entry) => entry.researchId)?.researchId
        ? await research.get(
            ownerId,
            marketResearch.find((entry) => entry.researchId)?.researchId ?? '',
          )
        : null);
    const findings = [
      ...(linkedResearch?.findings.map((finding) => finding.statement) ?? []),
      ...customers.map(
        (customer) =>
          `${customer.segmentName}: ${customer.problemStatement} (${EVIDENCE_LEVEL_LABELS[customer.evidenceLevel]})`,
      ),
      ...competitors.map(
        (competitor) =>
          `${competitor.name}: ${competitor.positioning ?? 'positioning not recorded'} (${EVIDENCE_LEVEL_LABELS[competitor.evidenceLevel]})`,
      ),
    ].slice(0, 40);
    const evidence = [
      ...evidenceFromResearch(linkedResearch),
      ...customers.flatMap((customer) => customer.observedEvidence),
      ...opportunities.flatMap((opportunity) => opportunity.evidence),
    ].slice(0, 100);
    const opportunityTitles = opportunities.map(
      (opportunity) =>
        `${opportunity.title} — ${OPPORTUNITY_LABELS[opportunity.opportunityType]}; validation priority ${opportunity.validationPriority}.`,
    );
    const risks = unique([
      ...competitors.flatMap((competitor) => competitor.risks),
      ...models.flatMap((model) => model.risks),
      ...opportunities.flatMap((opportunity) => opportunity.risks),
      ...growthPlans.flatMap((plan) => plan.risks),
    ]);
    const recommendations = opportunities
      .filter((opportunity) => opportunity.status !== 'dismissed')
      .map(
        (opportunity) =>
          `Validate “${opportunity.title}” with: ${opportunity.validationExperiment}`,
      )
      .slice(0, 20);
    const experimentLines = experiments.map(
      (experiment) =>
        `${experiment.title} — ${experiment.channel}; metric: ${experiment.successMetric}; period: ${experiment.measurementPeriod}; status: ${experiment.status}.`,
    );
    const unknowns = unique([
      ...(linkedResearch?.limitations ?? []),
      ...(linkedResearch?.gaps.filter((gap) => gap.status === 'open').map((gap) => gap.reason) ??
        []),
      ...competitors
        .filter((competitor) => !competitor.pricingSummary)
        .map((competitor) => `Public pricing was not recorded for ${competitor.name}.`),
      ...competitors
        .filter((competitor) => !competitor.websiteUrl)
        .map((competitor) => `An official website was not recorded for ${competitor.name}.`),
      'Private financial performance, market share and customer numbers are not inferred.',
      ...(marketResearch.length === 0
        ? ['No market research has been recorded for this workspace.']
        : []),
    ]);
    const citations = citationsFromResearch(linkedResearch);
    const version = await repository.nextReportVersion(ownerId, workspaceId, input.reportType);
    const generatedAt = iso(now());
    const title =
      clean(input.title, 200) ??
      `${REPORT_TYPE_LABELS[input.reportType]} — ${workspace.businessName}`;
    const executiveSummary = [
      `${workspace.businessName} is a ${workspace.stage}-stage business in ${workspace.industry ?? 'an unspecified industry'} focused on ${workspaceGeography(workspace)}.`,
      `${competitors.length} competitor profile${competitors.length === 1 ? '' : 's'}, ${customers.length} customer research record${customers.length === 1 ? '' : 's'} and ${opportunities.length} saved opportunit${opportunities.length === 1 ? 'y' : 'ies'} are recorded.`,
      citations.length > 0
        ? `${citations.length} external citation${citations.length === 1 ? '' : 's'} are preserved.`
        : 'No external citations are available, so this report does not claim external verification.',
    ].join(' ');
    const markdown = reportMarkdown({
      title,
      version,
      workspace,
      reportType: input.reportType,
      generatedAt,
      executiveSummary,
      findings,
      evidence,
      opportunities: opportunityTitles,
      risks,
      recommendations,
      experiments: experimentLines,
      unknowns,
      citations,
    });
    const record: BusinessReportRecord = {
      id: crypto.randomUUID(),
      ownerId,
      workspaceId,
      reportType: input.reportType,
      title,
      version,
      researchId: linkedResearch?.id ?? null,
      markdown,
      executiveSummary,
      findings,
      evidence,
      opportunities: opportunityTitles,
      risks,
      recommendations,
      experiments: experimentLines,
      unknowns,
      citations,
      generatedAt,
      createdAt: generatedAt,
    };
    const created = await repository.createReport(record);
    publish(WATERFLOW_TOPICS.businessReportGenerated, {
      workspaceId,
      reportId: created.id,
      reportType: created.reportType,
      version: created.version,
    });
    return created;
  }

  async function createMonitor(
    ownerId: string,
    workspaceId: string,
    input: CreateBusinessMonitorInput,
  ): Promise<BusinessMonitorRecord> {
    await workspaceOrThrow(ownerId, workspaceId);
    const target = required(input.target, 'Monitor target', 500);
    const objective =
      clean(input.objective, 2_000) ?? researchObjectiveForMonitor(input.monitorType, target, null);
    const cadence = input.cadence ?? 'weekly';
    const at = iso(now());
    let researchMonitor: Awaited<ReturnType<typeof monitoring.create>> | null = null;
    let limitation: string | null = null;
    let providerUnavailable = false;
    try {
      const researchStatus = await research.status(ownerId);
      if (!researchStatus.searchProvider.available) {
        providerUnavailable = true;
        limitation =
          'External research is not verified. The monitor is saved but paused until the search provider is available.';
      } else {
        researchMonitor = await monitoring.create(ownerId, {
          title: required(input.name, 'Monitor name', 200),
          objective,
          mode: 'hybrid',
          schedule: { cadence },
        });
      }
    } catch (error) {
      limitation =
        error instanceof Error
          ? error.message.slice(0, 500)
          : 'Research monitoring could not start.';
    }
    const record: BusinessMonitorRecord = {
      id: crypto.randomUUID(),
      ownerId,
      workspaceId,
      name: required(input.name, 'Monitor name', 200),
      monitorType: input.monitorType,
      target,
      objective,
      cadence,
      status: researchMonitor ? 'active' : providerUnavailable ? 'paused' : 'error',
      researchMonitorId: researchMonitor?.id ?? null,
      scheduleId: researchMonitor?.scheduleId ?? null,
      lastCheckedAt: null,
      lastChangeAt: null,
      errorDetail: limitation,
      createdAt: at,
      updatedAt: at,
    };
    const created = await repository.createMonitor(record);
    publish(WATERFLOW_TOPICS.businessMonitorCreated, {
      workspaceId,
      monitorId: created.id,
      monitorType: created.monitorType,
      researchMonitorId: created.researchMonitorId,
    });
    if (limitation) {
      logger.warn('business.monitor_create_failed', { workspaceId, limitation });
    }
    return created;
  }

  async function updateMonitor(
    ownerId: string,
    monitorId: string,
    input: UpdateBusinessMonitorInput,
  ): Promise<BusinessMonitorRecord> {
    await monitorOrThrow(ownerId, monitorId);
    const updated = await repository.updateMonitor(ownerId, monitorId, {
      ...(input.name !== undefined ? { name: required(input.name, 'Monitor name', 200) } : {}),
      ...(input.objective !== undefined ? { objective: clean(input.objective, 2_000) ?? '' } : {}),
      ...(input.cadence !== undefined ? { cadence: input.cadence } : {}),
      ...(input.status !== undefined ? { status: input.status } : {}),
    });
    publish(WATERFLOW_TOPICS.businessMonitorUpdated, {
      monitorId: updated.id,
      status: updated.status,
    });
    return updated;
  }

  async function controlMonitor(
    ownerId: string,
    monitorId: string,
    action: 'pause' | 'resume' | 'archive' | 'refresh',
  ): Promise<BusinessMonitorRecord> {
    const monitor = await monitorOrThrow(ownerId, monitorId);
    if (action === 'archive') {
      if (monitor.researchMonitorId) {
        try {
          await monitoring.pause(ownerId, monitor.researchMonitorId);
        } catch (error) {
          logger.warn('business.monitor_archive_pause_failed', { monitorId, error });
        }
      }
      return repository.updateMonitor(ownerId, monitorId, {
        status: 'archived',
        updatedAt: iso(now()),
      });
    }
    if (!monitor.researchMonitorId) {
      throw new ConflictError('This business monitor has no linked research monitor.');
    }
    if (action === 'pause') {
      await monitoring.pause(ownerId, monitor.researchMonitorId);
      return repository.updateMonitor(ownerId, monitorId, {
        status: 'paused',
        updatedAt: iso(now()),
      });
    }
    if (action === 'resume') {
      await monitoring.resume(ownerId, monitor.researchMonitorId);
      return repository.updateMonitor(ownerId, monitorId, {
        status: 'active',
        errorDetail: null,
        updatedAt: iso(now()),
      });
    }
    const result = await monitoring.run(ownerId, monitor.researchMonitorId, { trigger: 'manual' });
    const at = iso(now());
    return repository.updateMonitor(ownerId, monitorId, {
      status: 'active',
      lastCheckedAt: at,
      lastChangeAt: result.monitor.lastChangeSummary ? at : monitor.lastChangeAt,
      updatedAt: at,
    });
  }

  return {
    status,
    overview,
    contextFor,
    createWorkspace,
    updateWorkspace,
    listWorkspaces: (ownerId) => repository.listWorkspaces(ownerId),
    getWorkspace: (ownerId, workspaceId) => repository.getWorkspace(ownerId, workspaceId),
    createMarketResearch,
    refreshMarketResearch,
    createCompetitor,
    updateCompetitor,
    researchCompetitor,
    addObservation,
    compareCompetitors,
    createCustomerResearch,
    createBusinessModel,
    createOpportunity,
    convertOpportunity,
    createGrowthPlan,
    updateGrowthPlan,
    createExperiment,
    updateExperiment,
    generateReport,
    createMonitor,
    updateMonitor,
    controlMonitor,
    getReport: (ownerId, reportId) => repository.getReport(ownerId, reportId),
  };
}

let service: BusinessIntelligenceService | null = null;

export function getBusinessIntelligenceService(): BusinessIntelligenceService {
  service ??= createBusinessIntelligenceService();
  return service;
}

export function resetBusinessIntelligenceServiceForTests(): void {
  service = null;
}
