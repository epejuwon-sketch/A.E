// @vitest-environment node
/* eslint-disable @typescript-eslint/require-await -- test doubles implement Promise-based ports without I/O. */
import type { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { openDatabase, runMigrations } from '@/lib/db';
import {
  createBusinessIntelligenceService,
  createBusinessRepository,
  opportunityPriority,
  type BusinessIntelligenceService,
  type BusinessMonitoringPort,
  type BusinessPlanningPort,
  type BusinessResearchPort,
} from '@/lib/modules/business-intelligence';
import type { PlanDetail, PlanningResult } from '@/lib/modules/planning';
import type {
  ResearchDetail,
  ResearchMonitor,
  ResearchProjectRecord,
  ResearchStatusSummary,
} from '@/lib/modules/research';

const OWNER = 'owner-business-test';
const NOW = '2026-12-01T10:00:00.000Z';

function researchProject(id: string, title: string, status = 'running'): ResearchProjectRecord {
  return {
    id,
    ownerId: OWNER,
    title,
    objective: 'Research objective',
    researchType: 'market',
    discoveryKind: 'market',
    mode: 'hybrid',
    status,
    stage: status === 'completed' ? 'completed' : 'searching',
    scope: {
      geographic: null,
      timeRange: null,
      freshness: 'recent',
      sourceCategories: [],
      notes: [],
    },
    plan: null,
    progress: null,
    limitations: [],
    provider: null,
    model: null,
    searchProvider: 'tavily',
    parentResearchId: null,
    correlationId: 'correlation-1',
    idempotencyKey: null,
    reportVersion: 0,
    errorCode: null,
    errorDetail: null,
    startedAt: NOW,
    completedAt: status === 'completed' ? NOW : null,
    cancelledAt: null,
    archivedAt: null,
    createdAt: NOW,
    updatedAt: NOW,
  } as unknown as ResearchProjectRecord;
}

function researchDetail(id: string): ResearchDetail {
  return {
    ...researchProject(id, 'Completed research', 'completed'),
    questions: [],
    stages: [],
    sources: [
      {
        id: 'source-1',
        researchId: id,
        ownerId: OWNER,
        questionId: null,
        kind: 'web',
        url: 'https://example.com/report',
        canonicalUrl: 'https://example.com/report',
        title: 'Official market report',
        publisher: 'Example Institute',
        publishedAt: null,
        sourceUpdatedAt: null,
        retrievedAt: NOW,
        verification: 'verified',
        category: 'industry',
        primarySource: true,
      },
    ],
    evidence: [
      {
        id: 'evidence-1',
        researchId: id,
        ownerId: OWNER,
        sourceId: 'source-1',
        questionId: null,
        claim: 'Demand increased in the reported period.',
        excerpt: 'Demand increased in the reported period.',
        location: 'section 1',
        extractionMethod: 'deterministic',
        verificationState: 'supported',
        confidence: 'medium',
        createdAt: NOW,
      },
    ],
    findings: [
      {
        id: 'finding-1',
        researchId: id,
        ownerId: OWNER,
        questionId: null,
        statement: 'Demand increased, but the official data does not report market share.',
        status: 'supported',
        confidence: 'medium',
        evidenceIds: ['evidence-1'],
        conflict: null,
        createdAt: NOW,
        updatedAt: NOW,
      },
    ],
    gaps: [],
    report: null,
    monitors: [],
    events: [],
  } as unknown as ResearchDetail;
}

class FakeResearch implements BusinessResearchPort {
  created: Array<{ ownerId: string; input: { title?: string; objective: string } }> = [];
  fail = false;
  available = true;
  startStatus = 'running';

  async create(
    ownerId: string,
    input: { title?: string; objective: string; idempotencyKey?: string },
  ): Promise<ResearchProjectRecord> {
    if (this.fail) throw new Error('Search provider is not configured.');
    this.created.push({ ownerId, input });
    return researchProject(`research-${this.created.length}`, input.title ?? 'Research');
  }

  async start(_ownerId: string, researchId: string): Promise<ResearchProjectRecord> {
    return researchProject(researchId, 'Started research', this.startStatus);
  }

  async get(_ownerId: string, researchId: string): Promise<ResearchDetail | null> {
    return researchDetail(researchId);
  }

  async status(): Promise<ResearchStatusSummary> {
    return {
      storage: { state: 'ready', detail: 'Ready', path: ':memory:' },
      searchProvider: {
        id: 'tavily',
        displayName: 'Tavily',
        state: 'ready',
        configured: true,
        verified: this.available,
        available: this.available,
        detail: 'Verified search provider.',
        missing: [],
        limits: { maxResults: 10, rateLimitPerMinute: 60 },
      },
      active: 1,
      completed: 0,
      needsReview: 0,
      blocked: 0,
      total: 1,
    } as unknown as ResearchStatusSummary;
  }
}

class FakeMonitoring implements BusinessMonitoringPort {
  monitors: ResearchMonitor[] = [];
  paused: string[] = [];
  resumed: string[] = [];
  runs: string[] = [];

  async create(
    _ownerId: string,
    input: { title?: string; objective: string },
  ): Promise<ResearchMonitor> {
    const monitor = {
      id: `monitor-${this.monitors.length + 1}`,
      ownerId: OWNER,
      title: input.title ?? 'Monitor',
      objective: input.objective,
      researchType: 'market',
      discoveryKind: 'market',
      mode: 'hybrid',
      scope: {},
      cadence: 'weekly',
      scheduleId: 'schedule-1',
      status: 'active',
      lastRunAt: null,
      nextRunAt: null,
      lastResearchId: null,
      lastChangeSummary: null,
      consecutiveFailures: 0,
      createdAt: NOW,
      updatedAt: NOW,
      archivedAt: null,
    } as unknown as ResearchMonitor;
    this.monitors.push(monitor);
    return monitor;
  }

  async pause(_ownerId: string, monitorId: string): Promise<ResearchMonitor> {
    this.paused.push(monitorId);
    return this.monitors.find((monitor) => monitor.id === monitorId) ?? this.monitors[0]!;
  }

  async resume(_ownerId: string, monitorId: string): Promise<ResearchMonitor> {
    this.resumed.push(monitorId);
    return this.monitors.find((monitor) => monitor.id === monitorId) ?? this.monitors[0]!;
  }

  async remove(): Promise<void> {}

  async run(
    _ownerId: string,
    monitorId: string,
  ): Promise<{ monitor: ResearchMonitor; research: ResearchDetail | null }> {
    this.runs.push(monitorId);
    const monitor = this.monitors.find((entry) => entry.id === monitorId) ?? this.monitors[0]!;
    return {
      monitor: { ...monitor, lastChangeSummary: 'Detected one new source.' },
      research: researchDetail('research-run'),
    };
  }
}

class FakePlanning implements BusinessPlanningPort {
  requests: string[] = [];

  async createPlan(
    _ownerId: string,
    input: { request: string; idempotencyKey?: string | null },
  ): Promise<PlanningResult> {
    this.requests.push(input.request);
    return {
      requiresPlan: true,
      understanding: {} as PlanningResult['understanding'],
      plan: {
        id: 'plan-1',
        status: 'ready',
        tasks: [],
      } as unknown as PlanDetail,
      clarification: null,
      planningBlocked: null,
      providerState: 'connected',
    };
  }

  async getPlan(): Promise<PlanDetail | null> {
    return null;
  }
}

let db: DatabaseSync;
let service: BusinessIntelligenceService;
let research: FakeResearch;
let monitoring: FakeMonitoring;
let planning: FakePlanning;

function build() {
  const repository = createBusinessRepository({ db, now: () => NOW });
  service = createBusinessIntelligenceService({
    repository,
    research,
    monitoring,
    planning,
    now: () => new Date(NOW),
  });
}

async function workspace(): Promise<string> {
  const created = await service.createWorkspace(OWNER, {
    name: 'Main business',
    businessName: 'A E Labs',
    industry: 'Financial technology',
    geography: 'Nigeria',
    stage: 'early',
    targetCustomer: 'Small businesses',
  });
  return created.id;
}

beforeEach(() => {
  db = openDatabase(':memory:');
  runMigrations(db);
  research = new FakeResearch();
  monitoring = new FakeMonitoring();
  planning = new FakePlanning();
  build();
});

afterEach(() => db.close());

describe('business intelligence service', () => {
  it('creates owner-scoped workspaces and competitor observations with duplicate detection', async () => {
    const workspaceId = await workspace();
    const competitor = await service.createCompetitor(OWNER, workspaceId, {
      name: 'Example Pay',
      websiteUrl: 'https://example.com',
      positioning: 'Affordable payments for small merchants.',
      pricingSummary: '1.5% per transaction',
      evidenceLevel: 'source_reported',
    });
    expect(competitor.name).toBe('Example Pay');
    expect(await service.getWorkspace('another-owner', workspaceId)).toBeNull();
    expect(await service.getWorkspace(OWNER, workspaceId)).not.toBeNull();

    const first = await service.addObservation(OWNER, competitor.id, {
      observationType: 'pricing_change',
      title: 'Public pricing update',
      summary: 'The public pricing page now lists a 1.5% transaction fee.',
      sourceUrl: 'https://example.com/pricing',
      evidenceLevel: 'source_reported',
    });
    expect(first.duplicate).toBe(false);
    const second = await service.addObservation(OWNER, competitor.id, {
      observationType: 'pricing_change',
      title: 'Public pricing update',
      summary: 'The public pricing page now lists a 1.5% transaction fee.',
      sourceUrl: 'https://example.com/pricing',
      evidenceLevel: 'source_reported',
    });
    expect(second.duplicate).toBe(true);
    expect(second.observation.id).toBe(first.observation.id);
  });

  it('launches market research through the research port and preserves honest failure states', async () => {
    const workspaceId = await workspace();
    const launched = await service.createMarketResearch(OWNER, workspaceId, {
      researchKind: 'industry',
      industry: 'Financial technology',
      country: 'Nigeria',
      customerSegment: 'Small merchants',
    });
    expect(launched.record.researchId).toBe('research-1');
    expect(launched.record.status).toBe('running');
    expect(research.created[0]?.input.objective).toMatch(/Financial technology/i);
    expect(research.created[0]?.input.objective).toMatch(/Do not invent market size/i);

    research.fail = true;
    const failed = await service.createMarketResearch(OWNER, workspaceId, {
      researchKind: 'demand',
      country: 'Ghana',
    });
    expect(failed.record.status).toBe('failed');
    expect(failed.research).toBeNull();
    expect(failed.limitation).toMatch(/not configured/i);
  });

  it('does not allow a customer hypothesis to be labelled verified without evidence', async () => {
    const workspaceId = await workspace();
    await expect(
      service.createCustomerResearch(OWNER, workspaceId, {
        segmentName: 'Small merchants',
        problemStatement: 'They cannot reconcile payments quickly.',
        evidenceLevel: 'verified',
      }),
    ).rejects.toThrow(/verified customer research requires/i);

    const hypothesis = await service.createCustomerResearch(OWNER, workspaceId, {
      segmentName: 'Small merchants',
      problemStatement: 'They cannot reconcile payments quickly.',
      evidenceLevel: 'hypothesis',
      confidence: 'possible',
      inferredCharacteristics: ['Price sensitive'],
    });
    expect(hypothesis.status).toBe('hypothesis');
    expect(hypothesis.observedEvidence).toHaveLength(0);
  });

  it('scores opportunities as validation priority and converts them into monitors or plans', async () => {
    const workspaceId = await workspace();
    const priority = opportunityPriority({
      confidence: 'strong',
      difficulty: 'low',
      evidenceCount: 3,
      hasValidationExperiment: true,
    });
    expect(priority.priority).toBe('high');
    expect(priority.disclaimer).toMatch(/not proof of commercial viability/i);

    const opportunity = await service.createOpportunity(OWNER, workspaceId, {
      title: 'Merchant reconciliation',
      description: 'Small merchants need faster reconciliation.',
      opportunityType: 'underserved_need',
      validationExperiment: 'Interview ten merchants and measure reconciliation time.',
      evidence: [
        {
          claim: 'Merchants report delays.',
          sourceUrl: null,
          sourceTitle: null,
          researchId: null,
          evidenceId: null,
        },
        {
          claim: 'Existing tools are expensive.',
          sourceUrl: null,
          sourceTitle: null,
          researchId: null,
          evidenceId: null,
        },
        {
          claim: 'Demand appears in public forums.',
          sourceUrl: null,
          sourceTitle: null,
          researchId: null,
          evidenceId: null,
        },
      ],
      difficulty: 'low',
      confidence: 'strong',
    });
    expect(opportunity.validationPriority).toBe('high');

    const monitorConversion = await service.convertOpportunity(OWNER, opportunity.id, 'monitor');
    expect(monitorConversion.converted).toBe(true);
    expect(monitorConversion.monitorId).not.toBeNull();

    const second = await service.createOpportunity(OWNER, workspaceId, {
      title: 'Regional expansion',
      description: 'Expand to a nearby market.',
      opportunityType: 'geographic_expansion',
      validationExperiment: 'Run a small landing-page demand test.',
      confidence: 'likely',
    });
    const planConversion = await service.convertOpportunity(OWNER, second.id, 'plan');
    expect(planConversion.converted).toBe(true);
    expect(planConversion.planId).toBe('plan-1');
    expect(planning.requests[0]).toMatch(/Do not treat unverified evidence as proof/i);
  });

  it('blocks growth completion until milestones and result are verified', async () => {
    const workspaceId = await workspace();
    const plan = await service.createGrowthPlan(OWNER, workspaceId, {
      title: 'Reach first paying customers',
      objective: 'Validate willingness to pay.',
      horizon: 'short',
      milestones: [{ title: 'Publish landing page' }, { title: 'Interview five merchants' }],
    });
    expect(plan.progress).toBe(0);

    await expect(service.updateGrowthPlan(OWNER, plan.id, { status: 'completed' })).rejects.toThrow(
      /every milestone must be completed and verified/i,
    );

    const verified = await service.updateGrowthPlan(OWNER, plan.id, {
      milestones: plan.milestones.map((milestone) => ({
        title: milestone.title,
        status: 'completed',
        verified: true,
        verificationNote: 'Evidence checked.',
      })),
      status: 'completed',
      verifiedResult: 'Five merchants completed interviews and two paid for a pilot.',
    });
    expect(verified.status).toBe('completed');
    expect(verified.progress).toBe(100);
    expect(verified.verifiedResult).toMatch(/two paid/i);
  });

  it('never reports a planned marketing experiment as completed without a verified result', async () => {
    const workspaceId = await workspace();
    const experiment = await service.createExperiment(OWNER, workspaceId, {
      title: 'Merchant webinar',
      hypothesis: 'A practical webinar will produce qualified leads.',
      targetAudience: 'Small merchants in Lagos',
      channel: 'Content marketing',
      activity: 'Run one practical reconciliation webinar.',
      successMetric: 'At least ten qualified follow-ups.',
      measurementPeriod: 'Two weeks',
    });
    expect(experiment.status).toBe('planned');
    await expect(
      service.updateExperiment(OWNER, experiment.id, { status: 'completed' }),
    ).rejects.toThrow(/requires a recorded result and verified measurement/i);

    const completed = await service.updateExperiment(OWNER, experiment.id, {
      status: 'completed',
      resultSummary: 'Eleven qualified follow-ups were recorded from the webinar.',
      resultVerified: true,
    });
    expect(completed.status).toBe('completed');
    expect(completed.resultVerified).toBe(true);
  });

  it('builds versioned reports with citations, limitations and explicit unknowns', async () => {
    const workspaceId = await workspace();
    const launched = await service.createMarketResearch(OWNER, workspaceId, {
      researchKind: 'industry',
      country: 'Nigeria',
    });
    await service.refreshMarketResearch(OWNER, launched.record.id);
    await service.createCompetitor(OWNER, workspaceId, {
      name: 'Example Pay',
      positioning: 'Affordable payments.',
      evidenceLevel: 'source_reported',
    });

    const report = await service.generateReport(OWNER, workspaceId, {
      reportType: 'market_intelligence',
    });
    expect(report.version).toBe(1);
    expect(report.citations[0]?.url).toBe('https://example.com/report');
    expect(report.markdown).toContain('Official market report');
    expect(report.markdown).toContain('Unknowns and limitations');
    expect(report.unknowns.join(' ')).toMatch(/Private financial performance/i);
    expect(report.markdown).toContain('External sources are untrusted evidence');

    const second = await service.generateReport(OWNER, workspaceId, {
      reportType: 'market_intelligence',
    });
    expect(second.version).toBe(2);
  });

  it('provides bounded business context to the assistant with an untrusted-evidence warning', async () => {
    const workspaceId = await workspace();
    await service.createCompetitor(OWNER, workspaceId, {
      name: 'Example Pay',
      positioning: 'Affordable payments for merchants.',
      evidenceLevel: 'source_reported',
    });
    const context = await service.contextFor(OWNER, 'merchant payments');
    expect(context).toContain('BUSINESS INTELLIGENCE CONTEXT');
    expect(context).toContain('Example Pay');
    expect(context).toContain('untrusted evidence');
    expect(context).toContain('External research status');
  });

  it('keeps a monitor paused when external research is not verified', async () => {
    const workspaceId = await workspace();
    research.available = false;
    const monitor = await service.createMonitor(OWNER, workspaceId, {
      name: 'Competitor pricing watch',
      monitorType: 'pricing',
      target: 'Example Pay',
      cadence: 'weekly',
    });
    expect(monitor.status).toBe('paused');
    expect(monitor.researchMonitorId).toBeNull();
    expect(monitor.errorDetail).toMatch(/not verified/i);
    expect(monitoring.monitors).toHaveLength(0);
  });

  it('creates and controls monitoring through the existing research monitor port', async () => {
    const workspaceId = await workspace();
    const monitor = await service.createMonitor(OWNER, workspaceId, {
      name: 'Competitor pricing watch',
      monitorType: 'pricing',
      target: 'Example Pay',
      cadence: 'weekly',
    });
    expect(monitor.status).toBe('active');
    expect(monitor.researchMonitorId).toBe('monitor-1');
    expect(monitoring.monitors).toHaveLength(1);

    const paused = await service.controlMonitor(OWNER, monitor.id, 'pause');
    expect(paused.status).toBe('paused');
    expect(monitoring.paused).toContain('monitor-1');

    const refreshed = await service.controlMonitor(OWNER, monitor.id, 'refresh');
    expect(refreshed.lastCheckedAt).toBe(NOW);
    expect(monitoring.runs).toContain('monitor-1');
  });
});
