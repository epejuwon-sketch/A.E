// @vitest-environment node
/* eslint-disable @typescript-eslint/require-await */
import type { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { openDatabase, runMigrations } from '@/lib/db';
import {
  createBusinessOperationsRepository,
  createBusinessOperationsService,
  type BusinessOperationsService,
} from '@/lib/modules/business-operations';
import { createPlanningService, createSqlitePlanRepository } from '@/lib/modules/planning';
import {
  createGrowthOperationsRepository,
  createGrowthOperationsService,
  type GrowthOperationsService,
} from '@/lib/modules/growth-operations';
import type { WaterflowBus } from '@/lib/modules/waterflow/bus';

const OWNER = 'owner-growth-test';
const OTHER = 'other-growth-test';
const NOW = '2026-12-08T10:00:00.000Z';

let db: DatabaseSync;
let operations: BusinessOperationsService;
let service: GrowthOperationsService;
let providerUsable: boolean;
let busEvents: Array<{ topic: string; payload: Record<string, unknown> }>;
let executions: Array<Record<string, unknown>>;

const bus = {
  publish: async (envelope: { topic: string; payload: Record<string, unknown> }) => {
    busEvents.push({ topic: envelope.topic, payload: envelope.payload });
  },
} as unknown as WaterflowBus;

const execution = {
  createExecution: async (_ownerId: string, input: Record<string, unknown>) => {
    executions.push(input);
    return {
      execution: {
        id: `execution-${executions.length}`,
        approvalRequired: true,
        status: 'awaiting_approval',
      },
    };
  },
  startExecution: async () => ({ execution: { id: 'execution-1', status: 'queued' } }),
  list: async () => [],
  status: async () => ({ storage: { state: 'ready', detail: 'ready' }, jobsWorker: 'inline' }),
} as never;

const business = {
  overview: async (_ownerId: string, workspaceId: string) => ({
    workspace: { id: workspaceId },
    opportunities: [],
  }),
} as never;

const provider = {
  status: async () => ({
    id: 'gemini',
    displayName: 'Gemini',
    state: providerUsable ? 'connected' : 'unconfigured',
    verified: providerUsable,
    usable: providerUsable,
    detail: providerUsable ? 'Verified.' : 'Not configured.',
    model: 'gemini-test',
    checkedAt: NOW,
    lastVerifiedAt: providerUsable ? NOW : null,
    lastFailure: null,
  }),
  generate: async () => ({
    text: 'A careful draft with no invented testimonials.',
    provider: 'gemini',
    model: 'gemini-test',
    usage: null,
    finishReason: 'stop',
  }),
} as never;

beforeEach(() => {
  db = openDatabase(':memory:');
  runMigrations(db);
  providerUsable = false;
  busEvents = [];
  executions = [];
  const operationsRepository = createBusinessOperationsRepository({ db, now: () => NOW });
  const planningRepository = createSqlitePlanRepository({ db, now: () => NOW });
  const planning = createPlanningService({
    repository: planningRepository,
    bus,
    now: () => new Date(NOW),
  });
  operations = createBusinessOperationsService({
    repository: operationsRepository,
    planningRepository,
    planning,
    bus,
    now: () => new Date(NOW),
  });
  service = createGrowthOperationsService({
    repository: createGrowthOperationsRepository({ db, now: () => NOW }),
    operations,
    business,
    execution,
    provider,
    bus,
    now: () => new Date(NOW),
  });
});

afterEach(() => {
  db.close();
});

async function organisation() {
  return operations.createOrganisation(OWNER, {
    name: 'A E Growth Labs',
    industry: 'Software',
    country: 'Nigeria',
    currency: 'NGN',
    stage: 'solo',
    objectives: ['Grow with evidence'],
  });
}

async function campaignSetup() {
  const org = await organisation();
  const objective = await service.createObjective(OWNER, org.id, {
    title: 'Qualified leads',
    objective: 'Record qualified leads from education content',
    metric: 'qualified_leads',
    baselineValue: 0,
    targetValue: 20,
    unit: 'leads',
    periodStart: '2026-12-01',
    periodEnd: '2027-01-31',
  });
  const segment = await service.createSegment(OWNER, org.id, {
    name: 'Warm leads',
    description: 'Leads created from education content',
    criteria: [{ field: 'kind', operator: 'equals', value: 'lead' }],
    consentRequired: true,
  });
  const campaign = await service.createCampaign(OWNER, org.id, {
    title: 'December education campaign',
    objective: 'Educate prospects about measured delivery',
    valueProposition: 'Clear delivery without invented claims',
    channel: 'email',
    objectiveId: objective.id,
    segmentId: segment.id,
    successMetrics: ['qualified_leads', 'conversions'],
    measurementSource: 'manual provider export',
  });
  return { org, objective, segment, campaign };
}

describe('growth operations service', () => {
  it('creates an owner-scoped campaign version and requests approval for that exact hash', async () => {
    const { org, campaign } = await campaignSetup();
    const version = await service.createCampaignVersion(OWNER, campaign.id, []);
    expect(version.contentHash).toMatch(/^[a-f0-9]{64}$/);
    const request = await service.requestCampaignApproval(OWNER, campaign.id);
    expect(request.executionId).toBe('execution-1');
    expect(request.detail).toContain('Approval is not execution');
    const stored = await service.getCampaign(OWNER, campaign.id);
    expect(stored?.status).toBe('ready_for_approval');
    expect(executions[0]?.sourceType).toBe('growth_campaign');
    expect((executions[0]?.steps as Array<Record<string, unknown>>)[0]?.capabilityId).toBe(
      'growth.campaign.activate',
    );
    expect((await service.overview(OTHER, org.id)).campaigns).toHaveLength(0);
    expect(busEvents.some((entry) => entry.topic === 'growth.campaign.approval.required')).toBe(
      true,
    );
  });

  it('approves only the current version and rejects a stale approval', async () => {
    const { campaign } = await campaignSetup();
    const first = await service.createCampaignVersion(OWNER, campaign.id, []);
    await service.requestCampaignApproval(OWNER, campaign.id);
    await service.createCampaignVersion(OWNER, campaign.id, []);
    await expect(
      service.applyCampaignActivation(OWNER, campaign.id, first.id, first.contentHash),
    ).rejects.toThrow('newer version');
    const current = (await service.listCampaignVersions(OWNER, campaign.id))[0]!;
    const approved = await service.applyCampaignActivation(
      OWNER,
      campaign.id,
      current.id,
      current.contentHash,
    );
    expect(approved.status).toBe('approved');
    expect(approved.approvedAt).not.toBeNull();
  });

  it('excludes contacts without recorded consent from a consent-required segment', async () => {
    const { org, segment } = await campaignSetup();
    const granted = await service.createLead(OWNER, org.id, {
      name: 'Granted Lead',
      email: 'granted@example.com',
      consentStatus: 'granted',
      source: 'event',
    });
    await service.createLead(OWNER, org.id, {
      name: 'Unknown Lead',
      email: 'unknown@example.com',
      consentStatus: 'unknown',
      source: 'event',
    });
    const members = await service.segmentMembers(OWNER, segment.id);
    expect(members).toHaveLength(2);
    expect(members.find((entry) => entry.contactId === granted.contactId)?.included).toBe(true);
    expect(members.find((entry) => entry.email === 'unknown@example.com')?.included).toBe(false);
    expect(
      members.find((entry) => entry.email === 'unknown@example.com')?.exclusionReason,
    ).toContain('Consent');
  });

  it('deduplicates leads and never treats withdrawn consent as contactable', async () => {
    const { org, campaign } = await campaignSetup();
    const first = await service.createLead(OWNER, org.id, {
      campaignId: campaign.id,
      name: 'Duplicate Lead',
      email: 'same@example.com',
      consentStatus: 'granted',
    });
    const second = await service.createLead(OWNER, org.id, {
      campaignId: campaign.id,
      name: 'Duplicate Lead',
      email: 'same@example.com',
      consentStatus: 'granted',
    });
    expect(second.duplicate).toBe(true);
    expect(second.lead.id).toBe(first.lead.id);
    const withdrawn = await service.createLead(OWNER, org.id, {
      campaignId: campaign.id,
      name: 'Withdrawn Lead',
      email: 'withdrawn@example.com',
      consentStatus: 'withdrawn',
    });
    expect(withdrawn.lead.status).toBe('suppressed');
    expect(withdrawn.communicationEligible).toBe(false);
    await expect(service.convertLead(OWNER, withdrawn.lead.id, {})).rejects.toThrow('suppressed');
  });

  it('records an attributed conversion against a CRM opportunity', async () => {
    const { org, campaign } = await campaignSetup();
    const lead = await service.createLead(OWNER, org.id, {
      campaignId: campaign.id,
      name: 'Converted Lead',
      email: 'converted@example.com',
      consentStatus: 'granted',
      attributionMethod: 'utm',
    });
    const result = await service.convertLead(OWNER, lead.lead.id, {
      valueMinor: 250_000,
      currency: 'NGN',
    });
    expect(result.lead.status).toBe('converted');
    expect(result.lead.opportunityId).toBe(result.opportunityId);
    const overview = await operations.overview(OWNER, org.id);
    expect(overview.opportunities.some((entry) => entry.id === result.opportunityId)).toBe(true);
  });

  it('requires an observation before an experiment can complete', async () => {
    const { org, campaign } = await campaignSetup();
    const experiment = await service.createExperiment(OWNER, org.id, {
      campaignId: campaign.id,
      title: 'Subject line test',
      hypothesis: 'A clearer subject line increases qualified leads',
      intervention: 'Use a factual subject line',
      controlMethod: 'Existing subject line',
      primaryMetric: 'qualified_leads',
      sampleSizeLimitations: 'Small audience; do not generalise.',
    });
    await expect(
      service.completeExperiment(OWNER, experiment.id, {
        result: 'The measured difference was positive.',
        decision: 'Continue.',
      }),
    ).rejects.toThrow('observation');
    await service.addObservation(OWNER, experiment.id, {
      metric: 'qualified_leads',
      value: 4,
      unit: 'leads',
      source: 'manual export',
      periodStart: '2026-12-01',
      periodEnd: '2026-12-07',
      verificationStatus: 'manual',
    });
    const completed = await service.completeExperiment(OWNER, experiment.id, {
      result: 'Four qualified leads were recorded for the intervention.',
      decision: 'Keep the subject line.',
    });
    expect(completed.status).toBe('completed');
    expect(completed.completedAt).not.toBeNull();
  });

  it('keeps missing metrics missing and computes only from recorded values', async () => {
    const { org, campaign } = await campaignSetup();
    await service.recordMetric(OWNER, org.id, {
      campaignId: campaign.id,
      metric: 'cost',
      value: 1_000,
      unit: 'NGN',
      source: 'manual export',
      periodStart: '2026-12-01',
      periodEnd: '2026-12-07',
      verificationStatus: 'verified',
    });
    await service.recordMetric(OWNER, org.id, {
      campaignId: campaign.id,
      metric: 'leads',
      value: 10,
      unit: 'count',
      source: 'manual export',
      periodStart: '2026-12-01',
      periodEnd: '2026-12-07',
      verificationStatus: 'verified',
    });
    await service.recordMetric(OWNER, org.id, {
      campaignId: campaign.id,
      metric: 'conversions',
      value: 2,
      unit: 'count',
      source: 'manual export',
      periodStart: '2026-12-01',
      periodEnd: '2026-12-07',
      verificationStatus: 'manual',
    });
    await service.recordMetric(OWNER, org.id, {
      campaignId: campaign.id,
      metric: 'revenue',
      value: null,
      unit: 'NGN',
      source: 'manual export',
      periodStart: '2026-12-01',
      periodEnd: '2026-12-07',
      verificationStatus: 'unverified',
    });
    const analytics = await service.analytics(OWNER, org.id, campaign.id);
    expect(analytics.metrics.find((entry) => entry.metric === 'revenue')?.value).toBeNull();
    expect(analytics.derived.conversionRate).toBe(0.2);
    expect(analytics.derived.costPerLead).toBe(100);
    expect(analytics.derived.customerAcquisitionCost).toBe(500);
    expect(analytics.limitations.length).toBeGreaterThan(0);
  });

  it('does not generate content unless the provider is verified and usable', async () => {
    const { org } = await campaignSetup();
    await expect(
      service.generateContent(OWNER, org.id, {
        kind: 'social_post',
        title: 'Draft',
        brief: 'Explain measured delivery',
        body: 'brief',
      }),
    ).rejects.toThrow('not verified');
    providerUsable = true;
    const draft = await service.generateContent(OWNER, org.id, {
      kind: 'social_post',
      title: 'Draft',
      brief: 'Explain measured delivery',
      body: 'brief',
    });
    expect(draft.generatedBy).toBe('provider');
    expect(draft.providerModel).toBe('gemini-test');
    expect(draft.body).toContain('careful draft');
  });

  it('generates a report with provenance and limitations', async () => {
    const { org, campaign } = await campaignSetup();
    await service.recordMetric(OWNER, org.id, {
      campaignId: campaign.id,
      metric: 'leads',
      value: 8,
      unit: 'count',
      source: 'manual export',
      periodStart: '2026-12-01',
      periodEnd: '2026-12-07',
      verificationStatus: 'verified',
    });
    const report = await service.generateReport(OWNER, org.id, { campaignId: campaign.id });
    expect(report.title).toContain(campaign.title);
    expect(report.markdown).toContain('Limitations');
    expect(report.markdown).toContain('manual export');
    expect(report.markdown).toContain('does not prove causation');
  });
});
