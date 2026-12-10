import { createHash, randomUUID } from 'node:crypto';
import { getBusinessExecutionService } from '@/lib/modules/business-execution';
import {
  getBusinessIntelligenceService,
  type BusinessIntelligenceService,
} from '@/lib/modules/business-intelligence';
import {
  getBusinessOperationsService,
  type BusinessOperationsService,
} from '@/lib/modules/business-operations';
import type { GenerateResult, IntelligenceProvider } from '@/lib/modules/intelligence';
import { getDefaultProvider } from '@/lib/modules/intelligence';
import {
  createEnvelope,
  WATERFLOW_TOPICS,
  waterflow,
  type WaterflowBus,
} from '@/lib/modules/waterflow';
import {
  ConflictError,
  NotFoundError,
  ProviderUnavailableError,
  ValidationError,
} from '@/lib/platform/errors';
import { getGrowthOperationsRepository } from './repository';
import type {
  CampaignStatus,
  CampaignVersionPayload,
  ContentAssetRecord,
  ContentVersionRecord,
  CreateCampaignInput,
  CreateContentInput,
  CreateExperimentInput,
  CreateGrowthObjectiveInput,
  CreateGrowthSegmentInput,
  CreateLeadInput,
  CreateMetricInput,
  CreateObservationInput,
  GenerateContentInput,
  GrowthAnalytics,
  GrowthCampaignRecord,
  GrowthCampaignVersionRecord,
  GrowthCapabilityView,
  GrowthExperimentObservationRecord,
  GrowthExperimentRecord,
  GrowthIntelligence,
  GrowthLeadRecord,
  GrowthMetricRecord,
  GrowthMetricSummary,
  GrowthObjectiveRecord,
  GrowthOperationsRepository,
  GrowthOverview,
  GrowthRecommendation,
  GrowthReportRecord,
  GrowthSegmentMember,
  GrowthSegmentRecord,
  MetricName,
  SegmentCriteria,
  UpdateLeadInput,
} from './types';

const iso = (value: Date) => value.toISOString();
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const transitions: Record<CampaignStatus, CampaignStatus[]> = {
  draft: ['ready_for_approval', 'cancelled'],
  ready_for_approval: ['draft', 'approved', 'cancelled'],
  approved: ['scheduled', 'running', 'paused', 'cancelled'],
  scheduled: ['running', 'paused', 'cancelled'],
  running: ['paused', 'completed', 'failed', 'cancelled'],
  paused: ['running', 'cancelled'],
  completed: [],
  failed: ['cancelled'],
  cancelled: [],
};
const verified = new Set(['verified', 'provider_reported']);

export interface GrowthOperationsServiceOptions {
  repository?: GrowthOperationsRepository;
  operations?: Pick<
    BusinessOperationsService,
    | 'listOrganisations'
    | 'overview'
    | 'assertPermission'
    | 'listContacts'
    | 'getContact'
    | 'createContact'
    | 'addInteraction'
    | 'createOpportunity'
  >;
  business?: Pick<BusinessIntelligenceService, 'overview'>;
  execution?: Pick<
    ReturnType<typeof getBusinessExecutionService>,
    'createExecution' | 'startExecution' | 'list' | 'status'
  >;
  provider?: Pick<IntelligenceProvider, 'status' | 'generate'>;
  bus?: WaterflowBus;
  now?: () => Date;
}
export interface CampaignApprovalRequest {
  campaign: GrowthCampaignRecord;
  executionId: string;
  approvalRequired: boolean;
  status: string;
  detail: string;
}
export interface CampaignExecutionRequest {
  campaign: GrowthCampaignRecord;
  executionId: string;
  started: boolean;
  detail: string;
}
export interface LeadCreationResult {
  lead: GrowthLeadRecord;
  duplicate: boolean;
  contactId: string;
  communicationEligible: boolean;
  detail: string;
}

export interface GrowthOperationsService {
  status(ownerId: string): Promise<GrowthOverview['status']>;
  overview(ownerId: string, organisationId?: string | null): Promise<GrowthOverview>;
  contextFor(ownerId: string, query: string): Promise<string>;
  capabilities(ownerId: string, organisationId: string): Promise<GrowthCapabilityView>;
  createObjective(
    ownerId: string,
    organisationId: string,
    input: CreateGrowthObjectiveInput,
  ): Promise<GrowthObjectiveRecord>;
  updateObjective(
    ownerId: string,
    objectiveId: string,
    input: Partial<CreateGrowthObjectiveInput> & { status?: GrowthObjectiveRecord['status'] },
  ): Promise<GrowthObjectiveRecord>;
  createSegment(
    ownerId: string,
    organisationId: string,
    input: CreateGrowthSegmentInput,
  ): Promise<GrowthSegmentRecord>;
  updateSegment(
    ownerId: string,
    segmentId: string,
    input: Partial<CreateGrowthSegmentInput>,
  ): Promise<GrowthSegmentRecord>;
  segmentMembers(ownerId: string, segmentId: string): Promise<GrowthSegmentMember[]>;
  createCampaign(
    ownerId: string,
    organisationId: string,
    input: CreateCampaignInput,
  ): Promise<GrowthCampaignRecord>;
  updateCampaign(
    ownerId: string,
    campaignId: string,
    input: Partial<CreateCampaignInput>,
  ): Promise<GrowthCampaignRecord>;
  getCampaign(ownerId: string, campaignId: string): Promise<GrowthCampaignRecord | null>;
  createCampaignVersion(
    ownerId: string,
    campaignId: string,
    contentAssetIds?: string[],
  ): Promise<GrowthCampaignVersionRecord>;
  listCampaignVersions(ownerId: string, campaignId: string): Promise<GrowthCampaignVersionRecord[]>;
  requestCampaignApproval(ownerId: string, campaignId: string): Promise<CampaignApprovalRequest>;
  requestCampaignTransition(
    ownerId: string,
    campaignId: string,
    status: CampaignStatus,
  ): Promise<CampaignExecutionRequest>;
  applyCampaignActivation(
    ownerId: string,
    campaignId: string,
    versionId: string,
    versionHash: string,
  ): Promise<GrowthCampaignRecord>;
  applyCampaignStatus(
    ownerId: string,
    campaignId: string,
    status: CampaignStatus,
  ): Promise<GrowthCampaignRecord>;
  createContent(
    ownerId: string,
    organisationId: string,
    input: CreateContentInput,
  ): Promise<ContentAssetRecord>;
  updateContent(
    ownerId: string,
    contentId: string,
    input: Partial<CreateContentInput> & { status?: ContentAssetRecord['status'] },
  ): Promise<ContentAssetRecord>;
  generateContent(
    ownerId: string,
    organisationId: string,
    input: GenerateContentInput,
  ): Promise<ContentAssetRecord>;
  listContentVersions(ownerId: string, contentId: string): Promise<ContentVersionRecord[]>;
  createLead(
    ownerId: string,
    organisationId: string,
    input: CreateLeadInput,
  ): Promise<LeadCreationResult>;
  updateLead(ownerId: string, leadId: string, input: UpdateLeadInput): Promise<GrowthLeadRecord>;
  convertLead(
    ownerId: string,
    leadId: string,
    input: { valueMinor?: number | null; currency?: string; notes?: string },
  ): Promise<{ lead: GrowthLeadRecord; opportunityId: string }>;
  createExperiment(
    ownerId: string,
    organisationId: string,
    input: CreateExperimentInput,
  ): Promise<GrowthExperimentRecord>;
  updateExperiment(
    ownerId: string,
    experimentId: string,
    input: Partial<CreateExperimentInput> & { status?: GrowthExperimentRecord['status'] },
  ): Promise<GrowthExperimentRecord>;
  addObservation(
    ownerId: string,
    experimentId: string,
    input: CreateObservationInput,
  ): Promise<GrowthExperimentObservationRecord>;
  listObservations(
    ownerId: string,
    experimentId: string,
  ): Promise<GrowthExperimentObservationRecord[]>;
  completeExperiment(
    ownerId: string,
    experimentId: string,
    input: { result: string; decision: string },
  ): Promise<GrowthExperimentRecord>;
  recordMetric(
    ownerId: string,
    organisationId: string,
    input: CreateMetricInput,
  ): Promise<GrowthMetricRecord>;
  analytics(
    ownerId: string,
    organisationId: string,
    campaignId?: string | null,
  ): Promise<GrowthAnalytics>;
  generateReport(
    ownerId: string,
    organisationId: string,
    input: { campaignId?: string | null; reportType?: GrowthReportRecord['reportType'] },
  ): Promise<GrowthReportRecord>;
  intelligence(
    ownerId: string,
    organisationId: string,
    workspaceId?: string | null,
  ): Promise<GrowthIntelligence>;
}

export function createGrowthOperationsService(
  options: GrowthOperationsServiceOptions = {},
): GrowthOperationsService {
  const repository = options.repository ?? getGrowthOperationsRepository();
  const operations = options.operations ?? getBusinessOperationsService();
  const business = options.business ?? getBusinessIntelligenceService();
  const provider = options.provider ?? getDefaultProvider();
  const bus = options.bus ?? waterflow;
  const now = options.now ?? (() => new Date());
  const execution = () => options.execution ?? getBusinessExecutionService();
  const publish = (
    topic: (typeof WATERFLOW_TOPICS)[keyof typeof WATERFLOW_TOPICS],
    payload: Record<string, unknown>,
  ) => {
    void bus.publish(createEnvelope(topic, 'growth.operations', payload));
  };

  async function orgOrThrow(ownerId: string, organisationId: string) {
    const organisations = await operations.listOrganisations(ownerId);
    const organisation = organisations.find((entry) => entry.id === organisationId);
    if (!organisation) throw new NotFoundError('Business organisation not found.');
    return organisation;
  }
  async function permit(
    ownerId: string,
    organisationId: string,
    permission: Parameters<BusinessOperationsService['assertPermission']>[3],
  ) {
    await operations.assertPermission(ownerId, organisationId, null, permission);
  }
  async function campaignOrThrow(ownerId: string, campaignId: string) {
    const campaign = await repository.getCampaign(ownerId, campaignId);
    if (!campaign) throw new NotFoundError('Campaign not found.');
    return campaign;
  }
  async function segmentOrThrow(ownerId: string, segmentId: string) {
    const segment = await repository.getSegment(ownerId, segmentId);
    if (!segment) throw new NotFoundError('Audience segment not found.');
    return segment;
  }
  async function contentOrThrow(ownerId: string, contentId: string) {
    const asset = await repository.getContent(ownerId, contentId);
    if (!asset) throw new NotFoundError('Content asset not found.');
    return asset;
  }
  async function experimentOrThrow(ownerId: string, experimentId: string) {
    const record = await repository.getExperiment(ownerId, experimentId);
    if (!record) throw new NotFoundError('Growth experiment not found.');
    return record;
  }
  async function leadOrThrow(ownerId: string, leadId: string) {
    const record = await repository.getLead(ownerId, leadId);
    if (!record) throw new NotFoundError('Lead not found.');
    return record;
  }
  async function capabilityView(ownerId: string): Promise<GrowthCapabilityView> {
    const status = await execution().status(ownerId);
    const providerStatus = await provider.status();
    return {
      internalExecutionAvailable: status.storage.state === 'ready',
      jobWorker: status.jobsWorker,
      externalChannels: (['email', 'organic_social', 'search', 'website'] as const).map(
        (channel) => ({
          channel,
          state: 'unavailable' as const,
          detail: `No connected ${channel.replaceAll('_', ' ')} publishing or advertising provider is configured. External actions remain unavailable.`,
        }),
      ),
      contentGeneration: {
        state: providerStatus.state,
        available: providerStatus.usable,
        detail: providerStatus.usable
          ? 'The configured intelligence provider can generate drafts.'
          : 'Content generation is unavailable until the configured provider completes live verification.',
      },
    };
  }
  function summary(metric: MetricName, records: GrowthMetricRecord[]): GrowthMetricSummary {
    const values = records.filter((entry) => entry.value !== null);
    const verifications = new Set(records.map((entry) => entry.verificationStatus));
    const periods = records
      .flatMap((entry) => [entry.periodStart, entry.periodEnd])
      .filter(Boolean)
      .sort();
    return {
      metric,
      value: values.length ? values.reduce((sum, entry) => sum + (entry.value ?? 0), 0) : null,
      unit: records[0]?.unit ?? '',
      sampleCount: values.length,
      verification:
        records.length === 0
          ? 'missing'
          : verifications.size === 1
            ? records[0]!.verificationStatus
            : 'mixed',
      sources: [...new Set(records.map((entry) => entry.source).filter(Boolean))],
      periodStart: periods[0] ?? null,
      periodEnd: periods[periods.length - 1] ?? null,
      attributionMethods: [...new Set(records.map((entry) => entry.attributionMethod))],
      detail:
        records.length === 0
          ? 'No measurement has been recorded.'
          : values.length === 0
            ? 'Measurements exist but every value is null; missing is not zero.'
            : 'Sum of stored non-null measurements. Review provenance before relying on this value.',
    };
  }
  function analyticsFrom(
    records: GrowthMetricRecord[],
    campaignId: string | null,
    at: string,
  ): GrowthAnalytics {
    const names: MetricName[] = [
      'impressions',
      'reach',
      'clicks',
      'website_visits',
      'leads',
      'qualified_leads',
      'conversions',
      'revenue',
      'cost',
    ];
    const metrics = names.map((name) =>
      summary(
        name,
        records.filter((entry) => entry.metric === name),
      ),
    );
    const get = (name: MetricName) => metrics.find((entry) => entry.metric === name)?.value ?? null;
    const leads = get('leads');
    const conversions = get('conversions');
    const cost = get('cost');
    const revenue = get('revenue');
    const conversionRate =
      leads !== null && leads > 0 && conversions !== null ? conversions / leads : null;
    const costPerLead = cost !== null && leads !== null && leads > 0 ? cost / leads : null;
    const cac =
      cost !== null && conversions !== null && conversions > 0 ? cost / conversions : null;
    const roas = cost !== null && cost > 0 && revenue !== null ? revenue / cost : null;
    const limitations = [
      'A metric value is only as reliable as its recorded source and verification status.',
      'Manual entries are not treated as provider-verified results.',
      'Revenue attribution requires a documented attribution method; missing evidence is left null.',
      'Correlation is not causation. Do not infer campaign impact without a comparison or experiment.',
    ];
    if (records.some((entry) => entry.attributionMethod === 'none'))
      limitations.push(
        'Some metrics have no attribution method and cannot support revenue or acquisition claims.',
      );
    return {
      campaignId,
      generatedAt: at,
      metrics,
      derived: {
        conversionRate,
        costPerLead,
        customerAcquisitionCost: cac,
        returnOnAdSpend: roas,
        detail:
          conversionRate === null && cac === null && roas === null
            ? 'Derived rates are unavailable because the required numerator or denominator is missing.'
            : 'Derived values use only stored non-null metrics. Attribution limits still apply.',
      },
      provenance: records,
      limitations,
    };
  }
  function reportMarkdown(
    title: string,
    analytics: GrowthAnalytics,
    campaign: GrowthCampaignRecord | null,
  ): string {
    return [
      `# ${title}`,
      '',
      `Generated: ${analytics.generatedAt}`,
      campaign
        ? `Campaign: ${campaign.title} (${campaign.channel}, ${campaign.status})`
        : 'Scope: organisation growth summary',
      '',
      '## Metrics',
      '| Metric | Value | Unit | Verification | Sources |',
      '| --- | ---: | --- | --- | --- |',
      ...analytics.metrics.map(
        (entry) =>
          `| ${entry.metric.replaceAll('_', ' ')} | ${entry.value === null ? 'Not recorded' : entry.value} | ${entry.unit || '—'} | ${entry.verification} | ${entry.sources.join(', ') || '—'} |`,
      ),
      '',
      '## Derived measures',
      `- Conversion rate: ${analytics.derived.conversionRate === null ? 'Unavailable' : analytics.derived.conversionRate}`,
      `- Cost per lead: ${analytics.derived.costPerLead === null ? 'Unavailable' : analytics.derived.costPerLead}`,
      `- Customer acquisition cost: ${analytics.derived.customerAcquisitionCost === null ? 'Unavailable' : analytics.derived.customerAcquisitionCost}`,
      `- Return on ad spend: ${analytics.derived.returnOnAdSpend === null ? 'Unavailable' : analytics.derived.returnOnAdSpend}`,
      '',
      '## Limitations',
      ...analytics.limitations.map((entry) => `- ${entry}`),
      '',
      'This report is a snapshot of stored measurements. It does not prove causation or guarantee future performance.',
    ].join('\n');
  }

  return {
    async status(ownerId) {
      const storage = await repository.describe(ownerId);
      const organisations = await operations.listOrganisations(ownerId);
      const first = organisations[0];
      if (!first)
        return {
          storage,
          campaigns: 0,
          activeCampaigns: 0,
          leads: 0,
          convertedLeads: 0,
          verifiedMetrics: 0,
        };
      const [campaigns, leads, metrics] = await Promise.all([
        repository.listCampaigns(ownerId, first.id),
        repository.listLeads(ownerId, first.id),
        repository.listMetrics(ownerId, first.id),
      ]);
      return {
        storage,
        campaigns: campaigns.length,
        activeCampaigns: campaigns.filter((entry) =>
          ['approved', 'scheduled', 'running'].includes(entry.status),
        ).length,
        leads: leads.length,
        convertedLeads: leads.filter((entry) => entry.status === 'converted').length,
        verifiedMetrics: metrics.filter((entry) => verified.has(entry.verificationStatus)).length,
      };
    },
    async overview(ownerId, organisationId) {
      const organisations = await operations.listOrganisations(ownerId);
      const selected = organisationId
        ? organisations.find((entry) => entry.id === organisationId)
        : organisations[0];
      if (!selected)
        return {
          organisations: organisations.map((entry) => ({
            id: entry.id,
            name: entry.name,
            currency: entry.currency,
          })),
          objectives: [],
          segments: [],
          campaigns: [],
          content: [],
          leads: [],
          experiments: [],
          metrics: [],
          reports: [],
          executions: [],
          capabilities: await capabilityView(ownerId),
          status: {
            storage: await repository.describe(ownerId),
            campaigns: 0,
            activeCampaigns: 0,
            leads: 0,
            convertedLeads: 0,
            verifiedMetrics: 0,
          },
        };
      const [
        objectives,
        segments,
        campaigns,
        content,
        leads,
        experiments,
        metrics,
        reports,
        executions,
      ] = await Promise.all([
        repository.listObjectives(ownerId, selected.id),
        repository.listSegments(ownerId, selected.id),
        repository.listCampaigns(ownerId, selected.id),
        repository.listContent(ownerId, selected.id),
        repository.listLeads(ownerId, selected.id),
        repository.listExperiments(ownerId, selected.id),
        repository.listMetrics(ownerId, selected.id),
        repository.listReports(ownerId, selected.id),
        execution().list(ownerId, { organisationId: selected.id, limit: 50 }),
      ]);
      return {
        organisations: organisations.map((entry) => ({
          id: entry.id,
          name: entry.name,
          currency: entry.currency,
        })),
        objectives,
        segments,
        campaigns,
        content,
        leads,
        experiments,
        metrics,
        reports,
        executions: executions
          .filter(
            (entry) =>
              entry.sourceType?.startsWith('growth_') ||
              entry.objective.toLowerCase().includes('campaign'),
          )
          .map((entry) => ({
            id: entry.id,
            objective: entry.objective,
            status: entry.status,
            sourceType: entry.sourceType,
            sourceId: entry.sourceId,
            createdAt: entry.createdAt,
          })),
        capabilities: await capabilityView(ownerId),
        status: {
          storage: await repository.describe(ownerId),
          campaigns: campaigns.length,
          activeCampaigns: campaigns.filter((entry) =>
            ['approved', 'scheduled', 'running'].includes(entry.status),
          ).length,
          leads: leads.length,
          convertedLeads: leads.filter((entry) => entry.status === 'converted').length,
          verifiedMetrics: metrics.filter((entry) => verified.has(entry.verificationStatus)).length,
        },
      };
    },
    async contextFor(ownerId, query) {
      if (
        !/(growth|campaign|marketing|lead|audience|segment|acquisition|conversion|experiment|channel)/.test(
          query.toLowerCase(),
        )
      )
        return '';
      const organisations = await operations.listOrganisations(ownerId);
      if (!organisations.length) return '';
      const selected = organisations[0]!;
      const [campaigns, segments, leads, experiments] = await Promise.all([
        repository.listCampaigns(ownerId, selected.id),
        repository.listSegments(ownerId, selected.id),
        repository.listLeads(ownerId, selected.id),
        repository.listExperiments(ownerId, selected.id),
      ]);
      return [
        'GROWTH OPERATIONS CONTEXT',
        'These are stored owner records, not verified market facts. Missing metrics are missing, not zero.',
        `Campaigns: ${
          campaigns
            .slice(0, 8)
            .map((entry) => `${entry.title} [${entry.channel}, ${entry.status}]`)
            .join('; ') || 'none'
        }`,
        `Segments: ${
          segments
            .slice(0, 8)
            .map((entry) => entry.name)
            .join('; ') || 'none'
        }`,
        `Leads: ${leads.length} stored, ${leads.filter((entry) => entry.status === 'converted').length} converted.`,
        `Experiments: ${
          experiments
            .slice(0, 8)
            .map((entry) => `${entry.title} [${entry.status}]`)
            .join('; ') || 'none'
        }`,
      ]
        .join('\n')
        .slice(0, 6_000);
    },
    async capabilities(ownerId, organisationId) {
      await orgOrThrow(ownerId, organisationId);
      return capabilityView(ownerId);
    },
    async createObjective(ownerId, organisationId, input) {
      await orgOrThrow(ownerId, organisationId);
      await permit(ownerId, organisationId, 'project.manage');
      if (input.periodEnd < input.periodStart)
        throw new ValidationError('The period end must follow the period start.');
      const at = iso(now());
      const record = await repository.createObjective(ownerId, {
        id: randomUUID(),
        ownerId,
        organisationId,
        title: input.title,
        objective: input.objective,
        metric: input.metric,
        baselineValue: input.baselineValue ?? null,
        targetValue: input.targetValue ?? null,
        unit: input.unit ?? '',
        periodStart: input.periodStart,
        periodEnd: input.periodEnd,
        status: 'draft',
        createdAt: at,
        updatedAt: at,
      });
      publish(WATERFLOW_TOPICS.growthObjectiveCreated, { objectiveId: record.id, organisationId });
      return record;
    },
    async updateObjective(ownerId, objectiveId, input) {
      const existing = await repository.getObjective(ownerId, objectiveId);
      if (!existing) throw new NotFoundError('Growth objective not found.');
      await permit(ownerId, existing.organisationId, 'project.manage');
      const updated = await repository.updateObjective(ownerId, objectiveId, {
        ...input,
        updatedAt: iso(now()),
      });
      if (!updated) throw new NotFoundError('Growth objective not found.');
      return updated;
    },
    async createSegment(ownerId, organisationId, input) {
      await orgOrThrow(ownerId, organisationId);
      await permit(ownerId, organisationId, 'crm.read');
      validateCriteria(input.criteria);
      const at = iso(now());
      const record = await repository.createSegment(ownerId, {
        id: randomUUID(),
        ownerId,
        organisationId,
        name: input.name,
        description: input.description ?? '',
        criteria: input.criteria,
        manualIncludeContactIds: input.manualIncludeContactIds ?? [],
        manualExcludeContactIds: input.manualExcludeContactIds ?? [],
        consentRequired: input.consentRequired ?? true,
        source: input.source ?? 'owner',
        dataFreshness: input.dataFreshness ?? `Defined ${at}`,
        createdAt: at,
        updatedAt: at,
      });
      publish(WATERFLOW_TOPICS.growthSegmentCreated, { segmentId: record.id, organisationId });
      return record;
    },
    async updateSegment(ownerId, segmentId, input) {
      const existing = await segmentOrThrow(ownerId, segmentId);
      await permit(ownerId, existing.organisationId, 'crm.read');
      if (input.criteria) validateCriteria(input.criteria);
      const updated = await repository.updateSegment(ownerId, segmentId, {
        ...input,
        updatedAt: iso(now()),
      });
      if (!updated) throw new NotFoundError('Audience segment not found.');
      return updated;
    },
    async segmentMembers(ownerId, segmentId) {
      const segment = await segmentOrThrow(ownerId, segmentId);
      const [contacts, leads] = await Promise.all([
        operations.listContacts(ownerId, segment.organisationId),
        repository.listLeads(ownerId, segment.organisationId),
      ]);
      const byContact = new Map(leads.map((entry) => [entry.contactId, entry]));
      return contacts.map((contact) => {
        const lead = byContact.get(contact.id);
        const consent = lead?.consentStatus ?? 'unknown';
        const matched = segment.criteria.every((rule) => matches(contact, rule));
        const manuallyIncluded = segment.manualIncludeContactIds.includes(contact.id);
        const manuallyExcluded = segment.manualExcludeContactIds.includes(contact.id);
        const suppressed = lead?.status === 'suppressed' || consent === 'withdrawn';
        const consentBlocked =
          segment.consentRequired && consent !== 'granted' && consent !== 'not_required';
        const included =
          !manuallyExcluded && !suppressed && !consentBlocked && (matched || manuallyIncluded);
        return {
          contactId: contact.id,
          name: contact.name,
          company: contact.company,
          email: contact.email,
          contactKind: contact.kind,
          source: contact.source,
          consentStatus: consent,
          included,
          reason: manuallyIncluded
            ? 'Manually included in this segment.'
            : matched
              ? `Matches ${segment.criteria.length} recorded criteria.`
              : 'Does not match the recorded criteria.',
          exclusionReason: manuallyExcluded
            ? 'Manually excluded by the owner.'
            : suppressed
              ? 'Suppressed or consent withdrawn.'
              : consentBlocked
                ? 'Consent is not recorded for this segment.'
                : null,
        };
      });
    },
    async createCampaign(ownerId, organisationId, input) {
      await orgOrThrow(ownerId, organisationId);
      await permit(ownerId, organisationId, 'project.manage');
      if (input.objectiveId && !(await repository.getObjective(ownerId, input.objectiveId)))
        throw new NotFoundError('Growth objective not found.');
      if (input.segmentId) await segmentOrThrow(ownerId, input.segmentId);
      if (input.plannedStartAt && input.plannedEndAt && input.plannedEndAt < input.plannedStartAt)
        throw new ValidationError('The campaign end must follow its start.');
      const at = iso(now());
      const record = await repository.createCampaign(ownerId, {
        id: randomUUID(),
        ownerId,
        organisationId,
        objectiveId: input.objectiveId ?? null,
        segmentId: input.segmentId ?? null,
        businessWorkspaceId: input.businessWorkspaceId ?? null,
        title: input.title,
        objective: input.objective,
        valueProposition: input.valueProposition,
        channel: input.channel,
        status: 'draft',
        currentVersionId: null,
        budgetEstimateMinor: input.budgetEstimateMinor ?? null,
        currency: input.currency ?? 'NGN',
        plannedStartAt: input.plannedStartAt ?? null,
        plannedEndAt: input.plannedEndAt ?? null,
        successMetrics: input.successMetrics ?? [],
        measurementSource: input.measurementSource ?? '',
        requiredApprovals: input.requiredApprovals ?? [],
        approvedAt: null,
        createdAt: at,
        updatedAt: at,
      });
      publish(WATERFLOW_TOPICS.growthCampaignCreated, {
        campaignId: record.id,
        organisationId,
        channel: record.channel,
      });
      return record;
    },
    async updateCampaign(ownerId, campaignId, input) {
      const existing = await campaignOrThrow(ownerId, campaignId);
      await permit(ownerId, existing.organisationId, 'project.manage');
      if (['running', 'completed', 'cancelled'].includes(existing.status))
        throw new ConflictError('A running or terminal campaign cannot be edited.');
      if (input.segmentId) await segmentOrThrow(ownerId, input.segmentId);
      const updated = await repository.updateCampaign(ownerId, campaignId, {
        ...input,
        updatedAt: iso(now()),
      });
      if (!updated) throw new NotFoundError('Campaign not found.');
      return updated;
    },
    async getCampaign(ownerId, campaignId) {
      return repository.getCampaign(ownerId, campaignId);
    },
    async createCampaignVersion(ownerId, campaignId, contentAssetIds = []) {
      const campaign = await campaignOrThrow(ownerId, campaignId);
      await permit(ownerId, campaign.organisationId, 'project.manage');
      if (['running', 'completed', 'cancelled'].includes(campaign.status))
        throw new ConflictError('This campaign cannot receive a new version.');
      const versions = await repository.listCampaignVersions(ownerId, campaignId);
      const version = (versions[0]?.version ?? 0) + 1;
      const content = await repository.listContent(ownerId, campaign.organisationId);
      const payload: CampaignVersionPayload = {
        title: campaign.title,
        objective: campaign.objective,
        valueProposition: campaign.valueProposition,
        channel: campaign.channel,
        segmentId: campaign.segmentId,
        budgetEstimateMinor: campaign.budgetEstimateMinor,
        currency: campaign.currency,
        plannedStartAt: campaign.plannedStartAt,
        plannedEndAt: campaign.plannedEndAt,
        successMetrics: campaign.successMetrics,
        measurementSource: campaign.measurementSource,
        requiredApprovals: campaign.requiredApprovals,
        contentAssetIds: contentAssetIds.filter((id) =>
          content.some((entry) => entry.id === id && entry.campaignId === campaignId),
        ),
      };
      const contentHash = hash(payload);
      const record = await repository.createCampaignVersion(ownerId, {
        id: randomUUID(),
        ownerId,
        organisationId: campaign.organisationId,
        campaignId,
        version,
        payload,
        contentHash,
        createdBy: 'owner',
        createdAt: iso(now()),
      });
      await repository.updateCampaign(ownerId, campaignId, {
        currentVersionId: record.id,
        status: campaign.status === 'ready_for_approval' ? 'draft' : campaign.status,
        updatedAt: iso(now()),
      });
      publish(WATERFLOW_TOPICS.growthCampaignVersionCreated, {
        campaignId,
        versionId: record.id,
        version,
        contentHash,
      });
      return record;
    },
    async listCampaignVersions(ownerId, campaignId) {
      await campaignOrThrow(ownerId, campaignId);
      return repository.listCampaignVersions(ownerId, campaignId);
    },
    async requestCampaignApproval(ownerId, campaignId) {
      const campaign = await campaignOrThrow(ownerId, campaignId);
      await permit(ownerId, campaign.organisationId, 'project.manage');
      if (!['draft', 'ready_for_approval'].includes(campaign.status))
        throw new ConflictError('Only a draft campaign can request approval.');
      const version = (await repository.listCampaignVersions(ownerId, campaignId))[0];
      if (!version)
        throw new ConflictError('Create a campaign version before requesting approval.');
      const view = await execution().createExecution(ownerId, {
        organisationId: campaign.organisationId,
        objective: `Approve campaign version ${version.version}: ${campaign.title}`,
        sourceType: 'growth_campaign',
        sourceId: campaign.id,
        steps: [
          {
            capabilityId: 'growth.campaign.activate',
            title: `Activate campaign version ${version.version}`,
            input: {
              campaignId: campaign.id,
              versionId: version.id,
              versionHash: version.contentHash,
            },
          },
        ],
      });
      const updated = await repository.updateCampaign(ownerId, campaignId, {
        status: 'ready_for_approval',
        updatedAt: iso(now()),
      });
      publish(WATERFLOW_TOPICS.growthCampaignApprovalRequired, {
        campaignId,
        executionId: view.execution.id,
        versionId: version.id,
        versionHash: version.contentHash,
      });
      return {
        campaign: updated ?? campaign,
        executionId: view.execution.id,
        approvalRequired: view.execution.approvalRequired,
        status: view.execution.status,
        detail:
          'The approval plan binds this exact campaign version. Approval is not execution; start the execution after approval.',
      };
    },
    async requestCampaignTransition(ownerId, campaignId, status) {
      const campaign = await campaignOrThrow(ownerId, campaignId);
      await permit(ownerId, campaign.organisationId, 'project.manage');
      if (!transitions[campaign.status].includes(status))
        throw new ConflictError(`Campaign cannot move from ${campaign.status} to ${status}.`);
      const service = execution();
      const view = await service.createExecution(ownerId, {
        organisationId: campaign.organisationId,
        objective: `Move campaign to ${status}: ${campaign.title}`,
        sourceType: 'growth_campaign',
        sourceId: campaign.id,
        steps: [
          {
            capabilityId: 'growth.campaign.status.update',
            title: `Set campaign ${status}`,
            input: { campaignId: campaign.id, status },
          },
        ],
      });
      let started = false;
      let detail = 'The execution plan is ready. Start it from Business Execution.';
      try {
        await service.startExecution(ownerId, view.execution.id, {
          idempotencyKey: `growth-campaign:${campaignId}:${status}`,
        });
        started = true;
        detail = 'The status change was queued through the durable execution engine.';
      } catch (error) {
        detail = error instanceof Error ? error.message : 'The execution could not start.';
      }
      publish(WATERFLOW_TOPICS.growthCampaignExecutionStarted, {
        campaignId,
        executionId: view.execution.id,
        targetStatus: status,
        started,
      });
      return { campaign, executionId: view.execution.id, started, detail };
    },
    async applyCampaignActivation(ownerId, campaignId, versionId, versionHash) {
      const campaign = await campaignOrThrow(ownerId, campaignId);
      const versions = await repository.listCampaignVersions(ownerId, campaignId);
      const version = versions.find((entry) => entry.id === versionId);
      if (!version) throw new NotFoundError('The approved campaign version no longer exists.');
      if (version.contentHash !== versionHash)
        throw new ConflictError('The campaign version changed after approval.');
      if (campaign.currentVersionId !== versionId)
        throw new ConflictError('The campaign has a newer version. The approval is stale.');
      if (!['ready_for_approval', 'draft'].includes(campaign.status))
        throw new ConflictError('This campaign is not awaiting activation.');
      const updated = await repository.updateCampaign(ownerId, campaignId, {
        status: 'approved',
        approvedAt: iso(now()),
        updatedAt: iso(now()),
      });
      if (!updated) throw new NotFoundError('Campaign not found.');
      publish(WATERFLOW_TOPICS.growthCampaignApproved, { campaignId, versionId, versionHash });
      return updated;
    },
    async applyCampaignStatus(ownerId, campaignId, status) {
      const campaign = await campaignOrThrow(ownerId, campaignId);
      if (!transitions[campaign.status].includes(status))
        throw new ConflictError(`Campaign cannot move from ${campaign.status} to ${status}.`);
      const updated = await repository.updateCampaign(ownerId, campaignId, {
        status,
        updatedAt: iso(now()),
      });
      if (!updated) throw new NotFoundError('Campaign not found.');
      publish(WATERFLOW_TOPICS.growthCampaignStatusChanged, { campaignId, status });
      if (status === 'completed')
        publish(WATERFLOW_TOPICS.growthCampaignExecutionCompleted, { campaignId });
      return updated;
    },
    async createContent(ownerId, organisationId, input) {
      await orgOrThrow(ownerId, organisationId);
      await permit(ownerId, organisationId, 'project.manage');
      if (input.campaignId) await campaignOrThrow(ownerId, input.campaignId);
      const at = iso(now());
      const record = await repository.createContent(ownerId, {
        id: randomUUID(),
        ownerId,
        organisationId,
        campaignId: input.campaignId ?? null,
        kind: input.kind,
        title: input.title,
        body: input.body,
        sourceRefs: input.sourceRefs ?? [],
        brandVoice: input.brandVoice ?? '',
        status: 'draft',
        version: 1,
        generatedBy: 'owner',
        providerModel: null,
        createdAt: at,
        updatedAt: at,
      });
      await repository.createContentVersion(ownerId, {
        id: randomUUID(),
        ownerId,
        organisationId,
        contentAssetId: record.id,
        version: 1,
        title: record.title,
        body: record.body,
        sourceRefs: record.sourceRefs,
        brandVoice: record.brandVoice,
        status: record.status,
        generatedBy: record.generatedBy,
        providerModel: null,
        createdAt: at,
      });
      publish(WATERFLOW_TOPICS.growthContentDraftCreated, {
        contentId: record.id,
        campaignId: record.campaignId,
        kind: record.kind,
      });
      return record;
    },
    async updateContent(ownerId, contentId, input) {
      const existing = await contentOrThrow(ownerId, contentId);
      await permit(ownerId, existing.organisationId, 'project.manage');
      if (existing.status === 'archived')
        throw new ConflictError('An archived content draft cannot be edited.');
      const version = existing.version + 1;
      const updated = await repository.updateContent(ownerId, contentId, {
        ...input,
        version,
        updatedAt: iso(now()),
      });
      if (!updated) throw new NotFoundError('Content asset not found.');
      await repository.createContentVersion(ownerId, {
        id: randomUUID(),
        ownerId,
        organisationId: updated.organisationId,
        contentAssetId: updated.id,
        version,
        title: updated.title,
        body: updated.body,
        sourceRefs: updated.sourceRefs,
        brandVoice: updated.brandVoice,
        status: updated.status,
        generatedBy: updated.generatedBy,
        providerModel: updated.providerModel,
        createdAt: iso(now()),
      });
      return updated;
    },
    async generateContent(ownerId, organisationId, input) {
      await orgOrThrow(ownerId, organisationId);
      await permit(ownerId, organisationId, 'project.manage');
      const providerStatus = await provider.status();
      if (!providerStatus.usable)
        throw new ProviderUnavailableError(
          'The configured intelligence provider is not verified and usable for content generation.',
        );
      const organisation = await operations.overview(ownerId, organisationId);
      const result: GenerateResult = await provider.generate({
        systemInstruction:
          'You write marketing drafts for a business owner. Do not invent testimonials, customers, endorsements, performance figures, awards, or factual claims not present in the brief. Label uncertain claims. Return only the draft text.',
        messages: [
          {
            role: 'user',
            content: [
              `Organisation: ${organisation.organisation?.name ?? 'the business'}`,
              `Brand voice: ${input.brandVoice || 'clear, restrained, factual'}`,
              `Content type: ${input.kind}`,
              `Title: ${input.title}`,
              `Brief:\n${input.brief}`,
              input.sourceRefs?.length
                ? `Source references:\n${input.sourceRefs.join('\n')}`
                : 'No source references were supplied.',
            ].join('\n\n'),
          },
        ],
        maxOutputTokens: 1_800,
      });
      const at = iso(now());
      const record = await repository.createContent(ownerId, {
        id: randomUUID(),
        ownerId,
        organisationId,
        campaignId: input.campaignId ?? null,
        kind: input.kind,
        title: input.title,
        body: result.text.trim(),
        sourceRefs: input.sourceRefs ?? [],
        brandVoice: input.brandVoice ?? '',
        status: 'draft',
        version: 1,
        generatedBy: 'provider',
        providerModel: result.model,
        createdAt: at,
        updatedAt: at,
      });
      await repository.createContentVersion(ownerId, {
        id: randomUUID(),
        ownerId,
        organisationId,
        contentAssetId: record.id,
        version: 1,
        title: record.title,
        body: record.body,
        sourceRefs: record.sourceRefs,
        brandVoice: record.brandVoice,
        status: record.status,
        generatedBy: record.generatedBy,
        providerModel: record.providerModel,
        createdAt: at,
      });
      publish(WATERFLOW_TOPICS.growthContentDraftCreated, {
        contentId: record.id,
        campaignId: record.campaignId,
        kind: record.kind,
        generatedBy: 'provider',
      });
      return record;
    },
    async listContentVersions(ownerId, contentId) {
      await contentOrThrow(ownerId, contentId);
      return repository.listContentVersions(ownerId, contentId);
    },
    async createLead(ownerId, organisationId, input) {
      await orgOrThrow(ownerId, organisationId);
      await permit(ownerId, organisationId, 'crm.write');
      if (input.campaignId) await campaignOrThrow(ownerId, input.campaignId);
      const contacts = await operations.listContacts(ownerId, organisationId);
      let contact = input.contactId
        ? (contacts.find((entry) => entry.id === input.contactId) ?? null)
        : input.email
          ? (contacts.find((entry) => entry.email?.toLowerCase() === input.email!.toLowerCase()) ??
            null)
          : null;
      if (input.contactId && !contact)
        throw new NotFoundError('CRM contact not found in this organisation.');
      if (!contact) {
        if (!input.name?.trim())
          throw new ValidationError('A contact name or existing CRM contact is required.');
        contact = await operations.createContact(ownerId, organisationId, {
          kind: 'lead',
          name: input.name,
          email: input.email ?? null,
          phone: input.phone ?? null,
          company: input.company ?? null,
          source: input.source ?? 'growth',
          notes: input.qualification ?? '',
        });
      }
      const existing = await repository.findLeadByContact(
        ownerId,
        organisationId,
        contact.id,
        input.campaignId ?? null,
      );
      if (existing)
        return {
          lead: existing,
          duplicate: true,
          contactId: contact.id,
          communicationEligible:
            existing.consentStatus === 'granted' || existing.consentStatus === 'not_required',
          detail: 'A lead already exists for this contact and campaign. No duplicate was created.',
        };
      const at = iso(now());
      const consentStatus = input.consentStatus ?? 'unknown';
      const suppressed = consentStatus === 'withdrawn';
      const lead = await repository.createLead(ownerId, {
        id: randomUUID(),
        ownerId,
        organisationId,
        campaignId: input.campaignId ?? null,
        contactId: contact.id,
        source: input.source ?? 'growth',
        attributionMethod: input.attributionMethod ?? 'manual',
        status: suppressed ? 'suppressed' : 'new',
        qualification: input.qualification ?? '',
        consentStatus,
        consentSource: input.consentSource ?? '',
        suppressionReason: suppressed
          ? 'Consent was withdrawn before the lead was recorded.'
          : null,
        opportunityId: null,
        createdAt: at,
        updatedAt: at,
      });
      if (input.followUpDueAt)
        await operations.addInteraction(ownerId, contact.id, {
          kind: 'follow_up',
          summary: `Follow up with ${contact.name} about ${input.source ?? 'growth activity'}. No external message has been sent.`,
          dueAt: input.followUpDueAt,
        });
      publish(WATERFLOW_TOPICS.growthLeadCreated, {
        leadId: lead.id,
        campaignId: lead.campaignId,
        contactId: contact.id,
        consentStatus: lead.consentStatus,
      });
      return {
        lead,
        duplicate: false,
        contactId: contact.id,
        communicationEligible:
          lead.consentStatus === 'granted' || lead.consentStatus === 'not_required',
        detail:
          'The lead and any follow-up task are internal records. No external contact was made.',
      };
    },
    async updateLead(ownerId, leadId, input) {
      const lead = await leadOrThrow(ownerId, leadId);
      await permit(ownerId, lead.organisationId, 'crm.write');
      if (input.consentStatus === 'withdrawn') {
        input.status = 'suppressed';
        input.suppressionReason = input.suppressionReason ?? 'Consent was withdrawn.';
      }
      if (input.opportunityId) {
        const overview = await operations.overview(ownerId, lead.organisationId);
        if (!overview.opportunities.some((entry) => entry.id === input.opportunityId))
          throw new NotFoundError('Sales opportunity not found.');
      }
      const updated = await repository.updateLead(ownerId, leadId, {
        ...input,
        updatedAt: iso(now()),
      });
      if (!updated) throw new NotFoundError('Lead not found.');
      publish(WATERFLOW_TOPICS.growthLeadUpdated, {
        leadId,
        status: updated.status,
        consentStatus: updated.consentStatus,
      });
      return updated;
    },
    async convertLead(ownerId, leadId, input) {
      const lead = await leadOrThrow(ownerId, leadId);
      await permit(ownerId, lead.organisationId, 'crm.write');
      if (lead.status === 'suppressed')
        throw new ConflictError('A suppressed lead cannot be converted.');
      const opportunity = await operations.createOpportunity(ownerId, lead.organisationId, {
        contactId: lead.contactId,
        name: `Opportunity from ${lead.source}`,
        stage: 'qualified',
        valueMinor: input.valueMinor ?? null,
        currency: input.currency ?? 'NGN',
        notes:
          input.notes ?? 'Created from a growth lead. Conversion is recorded from stored CRM data.',
      });
      const updated = await repository.updateLead(ownerId, leadId, {
        status: 'converted',
        opportunityId: opportunity.id,
        updatedAt: iso(now()),
      });
      if (!updated) throw new NotFoundError('Lead not found.');
      publish(WATERFLOW_TOPICS.growthLeadConverted, { leadId, opportunityId: opportunity.id });
      return { lead: updated, opportunityId: opportunity.id };
    },
    async createExperiment(ownerId, organisationId, input) {
      await orgOrThrow(ownerId, organisationId);
      await permit(ownerId, organisationId, 'project.manage');
      if (input.campaignId) await campaignOrThrow(ownerId, input.campaignId);
      if (input.segmentId) await segmentOrThrow(ownerId, input.segmentId);
      if (input.startAt && input.endAt && input.endAt < input.startAt)
        throw new ValidationError('The experiment end must follow its start.');
      const at = iso(now());
      const record = await repository.createExperiment(ownerId, {
        id: randomUUID(),
        ownerId,
        organisationId,
        campaignId: input.campaignId ?? null,
        segmentId: input.segmentId ?? null,
        title: input.title,
        hypothesis: input.hypothesis,
        intervention: input.intervention,
        controlMethod: input.controlMethod ?? '',
        primaryMetric: input.primaryMetric,
        secondaryMetrics: input.secondaryMetrics ?? [],
        startAt: input.startAt ?? null,
        endAt: input.endAt ?? null,
        sampleSizeLimitations: input.sampleSizeLimitations ?? '',
        status: 'planned',
        result: '',
        decision: '',
        completedAt: null,
        createdAt: at,
        updatedAt: at,
      });
      publish(WATERFLOW_TOPICS.growthExperimentCreated, {
        experimentId: record.id,
        organisationId,
        primaryMetric: record.primaryMetric,
      });
      return record;
    },
    async updateExperiment(ownerId, experimentId, input) {
      const existing = await experimentOrThrow(ownerId, experimentId);
      await permit(ownerId, existing.organisationId, 'project.manage');
      if (input.status === 'completed')
        throw new ConflictError('Use completeExperiment with a result and observation evidence.');
      const updated = await repository.updateExperiment(ownerId, experimentId, {
        ...input,
        updatedAt: iso(now()),
      });
      if (!updated) throw new NotFoundError('Growth experiment not found.');
      return updated;
    },
    async addObservation(ownerId, experimentId, input) {
      const experiment = await experimentOrThrow(ownerId, experimentId);
      await permit(ownerId, experiment.organisationId, 'kpi.write');
      const record = await repository.createObservation(ownerId, {
        id: randomUUID(),
        ownerId,
        organisationId: experiment.organisationId,
        experimentId,
        metric: input.metric,
        value: input.value,
        unit: input.unit,
        source: input.source,
        periodStart: input.periodStart,
        periodEnd: input.periodEnd,
        collectedAt: iso(now()),
        verificationStatus: input.verificationStatus ?? 'manual',
        note: input.note ?? '',
        createdAt: iso(now()),
      });
      publish(WATERFLOW_TOPICS.growthMetricRecorded, {
        experimentId,
        metric: record.metric,
        verificationStatus: record.verificationStatus,
      });
      return record;
    },
    async listObservations(ownerId, experimentId) {
      await experimentOrThrow(ownerId, experimentId);
      return repository.listObservations(ownerId, experimentId);
    },
    async completeExperiment(ownerId, experimentId, input) {
      const experiment = await experimentOrThrow(ownerId, experimentId);
      await permit(ownerId, experiment.organisationId, 'project.manage');
      if (input.result.trim().length < 10)
        throw new ValidationError('A meaningful result is required before completion.');
      const observations = await repository.listObservations(ownerId, experimentId);
      if (observations.length === 0)
        throw new ConflictError(
          'An experiment cannot complete without at least one recorded observation.',
        );
      const updated = await repository.updateExperiment(ownerId, experimentId, {
        status: 'completed',
        result: input.result,
        decision: input.decision,
        completedAt: iso(now()),
        updatedAt: iso(now()),
      });
      if (!updated) throw new NotFoundError('Growth experiment not found.');
      publish(WATERFLOW_TOPICS.growthExperimentCompleted, {
        experimentId,
        primaryMetric: experiment.primaryMetric,
        observationCount: observations.length,
      });
      return updated;
    },
    async recordMetric(ownerId, organisationId, input) {
      await orgOrThrow(ownerId, organisationId);
      await permit(ownerId, organisationId, 'kpi.write');
      if (input.campaignId) await campaignOrThrow(ownerId, input.campaignId);
      if (input.experimentId) await experimentOrThrow(ownerId, input.experimentId);
      if (input.value !== null && !Number.isFinite(input.value))
        throw new ValidationError('A metric value must be finite or null.');
      const at = iso(now());
      const record = await repository.createMetric(ownerId, {
        id: randomUUID(),
        ownerId,
        organisationId,
        campaignId: input.campaignId ?? null,
        experimentId: input.experimentId ?? null,
        metric: input.metric,
        value: input.value,
        unit: input.unit,
        source: input.source,
        periodStart: input.periodStart,
        periodEnd: input.periodEnd,
        collectedAt: input.collectedAt ?? at,
        verificationStatus: input.verificationStatus ?? 'manual',
        attributionMethod: input.attributionMethod ?? 'none',
        note: input.note ?? '',
        createdAt: at,
      });
      publish(WATERFLOW_TOPICS.growthMetricRecorded, {
        metricId: record.id,
        campaignId: record.campaignId,
        metric: record.metric,
        verificationStatus: record.verificationStatus,
      });
      return record;
    },
    async analytics(ownerId, organisationId, campaignId) {
      await orgOrThrow(ownerId, organisationId);
      const metrics = await repository.listMetrics(ownerId, organisationId, campaignId ?? null);
      return analyticsFrom(metrics, campaignId ?? null, iso(now()));
    },
    async generateReport(ownerId, organisationId, input) {
      await orgOrThrow(ownerId, organisationId);
      await permit(ownerId, organisationId, 'report.generate');
      const campaign = input.campaignId ? await campaignOrThrow(ownerId, input.campaignId) : null;
      const analytics = await this.analytics(ownerId, organisationId, input.campaignId ?? null);
      const reportType = input.reportType ?? (campaign ? 'campaign_performance' : 'growth_summary');
      const title = campaign
        ? `Campaign performance: ${campaign.title}`
        : 'Growth operations summary';
      const record = await repository.createReport(ownerId, {
        id: randomUUID(),
        ownerId,
        organisationId,
        campaignId: campaign?.id ?? null,
        reportType,
        title,
        markdown: reportMarkdown(title, analytics, campaign),
        generatedAt: iso(now()),
        createdBy: 'growth-operations',
      });
      publish(WATERFLOW_TOPICS.growthReportGenerated, {
        reportId: record.id,
        organisationId,
        campaignId: record.campaignId,
        reportType,
      });
      return record;
    },
    async intelligence(ownerId, organisationId, workspaceId) {
      await orgOrThrow(ownerId, organisationId);
      const [campaigns, metrics] = await Promise.all([
        repository.listCampaigns(ownerId, organisationId),
        repository.listMetrics(ownerId, organisationId),
      ]);
      const recommendations: GrowthRecommendation[] = [];
      const limitations = [
        'Recommendations are based on stored owner records and are not proof of market demand.',
        'Research evidence remains untrusted until independently verified.',
      ];
      const opportunities: GrowthIntelligence['opportunities'] = [];
      if (workspaceId) {
        const overview = await business.overview(ownerId, workspaceId);
        for (const opportunity of overview.opportunities.slice(0, 8)) {
          opportunities.push({
            id: opportunity.id,
            title: opportunity.title,
            confidence: opportunity.confidence,
            evidenceCount: opportunity.evidence.length,
          });
          recommendations.push({
            title: `Validate: ${opportunity.title}`,
            recommendation: `Create a small experiment for "${opportunity.title}" before committing campaign budget. Validation priority: ${opportunity.validationPriority}.`,
            evidence: opportunity.evidence.map((entry) => entry.claim).slice(0, 5),
            uncertainty: `Confidence is ${opportunity.confidence}. Evidence count: ${opportunity.evidence.length}. No commercial outcome is guaranteed.`,
            source: 'business-intelligence',
          });
        }
      }
      for (const campaign of campaigns) {
        const rows = metrics.filter((entry) => entry.campaignId === campaign.id);
        const cost = rows
          .filter((entry) => entry.metric === 'cost')
          .reduce((sum, entry) => sum + (entry.value ?? 0), 0);
        const conversions = rows.filter((entry) => entry.metric === 'conversions');
        if (cost > 0 && conversions.length === 0)
          recommendations.push({
            title: `Measure outcomes for ${campaign.title}`,
            recommendation:
              'Record conversion evidence before increasing spend or claiming performance.',
            evidence: [
              `Stored cost exists but no conversion measurement is recorded for campaign ${campaign.id}.`,
            ],
            uncertainty:
              'Missing conversion data may mean the outcome was not measured, not that it was zero.',
            source: 'growth-data',
          });
      }
      return { workspaceId: workspaceId ?? null, recommendations, opportunities, limitations };
    },
  };
}

function validateCriteria(criteria: SegmentCriteria[]): void {
  const allowed = new Set([
    'kind',
    'status',
    'source',
    'company',
    'has_email',
    'has_phone',
    'lifecycle_stage',
    'product_interest',
    'preference',
  ]);
  for (const criterion of criteria) {
    if (!allowed.has(criterion.field))
      throw new ValidationError(`Unsupported segment criterion: ${criterion.field}.`);
    if (!['equals', 'contains', 'exists'].includes(criterion.operator))
      throw new ValidationError('Unsupported segment operator.');
  }
}

function matches(
  contact: {
    kind: string;
    status: string;
    source: string | null;
    company: string | null;
    email: string | null;
    phone: string | null;
    notes: string;
  },
  rule: SegmentCriteria,
): boolean {
  const actual = (() => {
    switch (rule.field) {
      case 'kind':
      case 'lifecycle_stage':
        return contact.kind;
      case 'status':
        return contact.status;
      case 'source':
        return contact.source ?? '';
      case 'company':
        return contact.company ?? '';
      case 'has_email':
        return Boolean(contact.email);
      case 'has_phone':
        return Boolean(contact.phone);
      case 'product_interest':
      case 'preference':
        return contact.notes;
      default:
        return '';
    }
  })();
  if (rule.operator === 'exists') return rule.value === false ? !actual : Boolean(actual);
  if (typeof actual === 'boolean') return actual === Boolean(rule.value);
  if (rule.operator === 'contains')
    return String(actual)
      .toLowerCase()
      .includes(String(rule.value ?? '').toLowerCase());
  return String(actual).toLowerCase() === String(rule.value ?? '').toLowerCase();
}

let service: GrowthOperationsService | null = null;
export function getGrowthOperationsService(): GrowthOperationsService {
  service ??= createGrowthOperationsService();
  return service;
}
export function resetGrowthOperationsServiceForTests(): void {
  service = null;
}
