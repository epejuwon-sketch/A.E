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
import {
  createGrowthOperationsRepository,
  createGrowthOperationsService,
  GrowthSyncBusyError,
  type GrowthOperationsService,
  type GrowthOperationsRepository,
  type GrowthSchedulePort,
} from '@/lib/modules/growth-operations';
import type { JobSchedule } from '@/lib/modules/jobs/types';
import type { WaterflowBus } from '@/lib/modules/waterflow/bus';

const OWNER = 'owner-growth-integrations';
const OTHER = 'other-growth-integrations';
const NOW = '2026-12-08T10:00:00.000Z';

let db: DatabaseSync;
let operations: BusinessOperationsService;
let service: GrowthOperationsService;
let repository: GrowthOperationsRepository;
let googleReady: boolean;
let accountExpired: boolean;
let accountRevoked: boolean;
let missingScopes: string[];
let reportFails: boolean;
let analyticsCalls: number;
let searchCalls: number;
let events: string[];
let notifications: Array<{ dedupeKey?: string | null; title: string }>;
let schedules: JobSchedule[];
let queuedJobs: Array<{ jobType: string; idempotencyKey?: string | null }>;
let scheduleSequence: number;

const bus = {
  publish: async (envelope: { topic: string }) => {
    events.push(envelope.topic);
  },
} as unknown as WaterflowBus;

const digital = {
  status: async () => ({
    account: {
      connected: googleReady,
      email: googleReady ? 'owner@example.test' : null,
      expired: accountExpired,
      revoked: accountRevoked,
    },
    credentials: {
      adsDeveloperToken: { state: 'unconfigured', detail: 'not configured' },
      adsApiVersion: null,
      adsLoginCustomerId: null,
      mapsApiKey: { state: 'unconfigured', detail: 'not configured' },
    },
    providers: [
      {
        id: 'analytics',
        name: 'Google Analytics',
        verified: googleReady,
        connectionState: googleReady ? 'connected' : 'unconfigured',
        missingScopes,
      },
      {
        id: 'search-console',
        name: 'Google Search Console',
        verified: googleReady,
        connectionState: googleReady ? 'connected' : 'unconfigured',
        missingScopes,
      },
    ],
    readyOperations: [],
    checkedAt: NOW,
    limitations: [],
  }),
  analyticsProperties: async () => {
    analyticsCalls += 1;
    return {
      items: [
        {
          propertyId: 'properties/123',
          displayName: 'A E Website',
          accountId: 'accounts/1',
          accountName: 'A E Account',
          currencyCode: 'NGN',
          timeZone: 'Africa/Lagos',
          propertyType: 'PROPERTY_TYPE_ORDINARY',
          observedAt: NOW,
        },
      ],
      nextPageToken: null,
    };
  },
  analyticsReport: async (
    _ownerId: string,
    input: { dimensions?: string[]; metrics?: string[] },
  ) => {
    analyticsCalls += 1;
    if (reportFails) throw new Error('Google Data API rejected the report.');
    const dimensions = input.dimensions ?? [];
    const metrics = input.metrics ?? [];
    const rows =
      dimensions.length === 1
        ? [
            {
              date: '20261201',
              activeUsers: 10,
              totalUsers: 12,
              sessions: 15,
              engagedSessions: 8,
              engagementRate: 0.5,
              screenPageViews: 30,
              keyEvents: 2,
            },
          ]
        : dimensions[1] === 'sessionDefaultChannelGroup'
          ? [
              {
                date: '20261201',
                sessionDefaultChannelGroup: 'Organic Search',
                sessions: 9,
                activeUsers: 7,
                keyEvents: 1,
              },
            ]
          : [
              {
                date: '20261201',
                landingPagePlusQueryString: '/',
                sessions: 6,
                keyEvents: 1,
              },
            ];
    return {
      propertyId: 'properties/123',
      startDate: '2026-12-01',
      endDate: '2026-12-07',
      dimensions,
      metrics,
      rows,
      rowCount: rows.length,
      currencyCode: 'NGN',
      timeZone: 'Africa/Lagos',
      dataFreshness: 'final',
      sampling: 'not sampled',
      observedAt: NOW,
      limitations: ['Provider-reported values.'],
    };
  },
  searchProperties: async () => {
    searchCalls += 1;
    return [
      {
        siteUrl: 'https://ae.example/',
        permissionLevel: 'siteOwner',
        observedAt: NOW,
      },
    ];
  },
  searchPerformance: async (_ownerId: string, input: { dimensions?: string[] }) => {
    searchCalls += 1;
    if (reportFails) throw new Error('Search Console rejected the request.');
    const dimensions = input.dimensions ?? [];
    const rows = [
      dimensions.length === 1
        ? { keys: ['20261201'], clicks: 10, impressions: 100, ctr: 0.1, position: 4 }
        : dimensions[1] === 'query'
          ? {
              keys: ['20261201', 'a e assistant'],
              clicks: 6,
              impressions: 50,
              ctr: 0.12,
              position: 3,
            }
          : {
              keys: ['20261201', 'example'],
              clicks: 6,
              impressions: 50,
              ctr: 0.12,
              position: 3,
            },
    ];
    return {
      siteUrl: 'https://ae.example/',
      startDate: '2026-12-01',
      endDate: '2026-12-07',
      dimensions,
      rows,
      responseAggregationType: 'byPage',
      observedAt: NOW,
      limitations: ['Search data may be delayed.'],
    };
  },
} as never;

const scheduler: GrowthSchedulePort = {
  list: async (ownerId) => schedules.filter((entry) => entry.ownerId === ownerId),
  create: async (ownerId, input) => {
    scheduleSequence += 1;
    const schedule = {
      id: `schedule-${scheduleSequence}`,
      ownerId,
      jobType: input.jobType,
      title: input.title,
      description: input.description ?? '',
      payload: input.payload,
      scheduleKind: input.scheduleKind,
      intervalMinutes: input.intervalMinutes ?? null,
      timeOfDay: input.timeOfDay ?? null,
      dayOfWeek: input.dayOfWeek ?? null,
      dayOfMonth: input.dayOfMonth ?? null,
      timezone: input.timezone ?? 'UTC',
      startAt: input.startAt ?? NOW,
      endAt: input.endAt ?? null,
      nextRunAt: NOW,
      lastRunAt: null,
      status: 'active',
      missedPolicy: input.missedPolicy ?? 'run_once',
      priority: input.priority ?? 50,
      maxRetries: input.maxRetries ?? 3,
      timeoutMs: input.timeoutMs ?? 180_000,
      approvalRequired: input.approvalRequired ?? false,
      notifyOn: input.notifyOn ?? 'failure',
      lastErrorCode: null,
      lastErrorDetail: null,
      createdAt: NOW,
      updatedAt: NOW,
    } satisfies JobSchedule;
    schedules.push(schedule);
    return schedule;
  },
  update: async (ownerId, id, input) => {
    const schedule = schedules.find((entry) => entry.ownerId === ownerId && entry.id === id);
    if (!schedule) throw new Error('schedule not found');
    Object.assign(schedule, {
      title: input.title,
      description: input.description ?? '',
      payload: input.payload,
      intervalMinutes: input.intervalMinutes ?? null,
      timezone: input.timezone ?? schedule.timezone,
      startAt: input.startAt ?? schedule.startAt,
      status: 'active',
      nextRunAt: NOW,
      updatedAt: NOW,
    });
    return schedule;
  },
  pause: async (ownerId, id) => {
    const schedule = schedules.find((entry) => entry.ownerId === ownerId && entry.id === id);
    if (!schedule) throw new Error('schedule not found');
    schedule.status = 'paused';
    return schedule;
  },
  resume: async (ownerId, id) => {
    const schedule = schedules.find((entry) => entry.ownerId === ownerId && entry.id === id);
    if (!schedule) throw new Error('schedule not found');
    schedule.status = 'active';
    return schedule;
  },
  cancel: async (ownerId, id) => {
    const schedule = schedules.find((entry) => entry.ownerId === ownerId && entry.id === id);
    if (!schedule) throw new Error('schedule not found');
    schedule.status = 'cancelled';
    return schedule;
  },
  createJob: async (_ownerId, input) => {
    queuedJobs.push({ jobType: input.jobType, idempotencyKey: input.idempotencyKey });
    return { job: { id: `job-${queuedJobs.length}` }, deduplicated: false };
  },
};

beforeEach(() => {
  db = openDatabase(':memory:');
  runMigrations(db);
  googleReady = true;
  accountExpired = false;
  accountRevoked = false;
  missingScopes = [];
  reportFails = false;
  analyticsCalls = 0;
  searchCalls = 0;
  events = [];
  notifications = [];
  schedules = [];
  queuedJobs = [];
  scheduleSequence = 0;
  const operationsRepository = createBusinessOperationsRepository({ db, now: () => NOW });
  operations = createBusinessOperationsService({
    repository: operationsRepository,
    planningRepository: { list: async () => [] } as never,
    planning: { overview: async () => ({}) } as never,
    bus,
    now: () => new Date(NOW),
  });
  repository = createGrowthOperationsRepository({ db, now: () => NOW });
  service = createGrowthOperationsService({
    repository,
    operations,
    business: {
      overview: async () => ({ opportunities: [] }),
      listWorkspaces: async () => [{ id: 'workspace-1' }],
      createMarketResearch: async () => ({
        record: { id: 'research-1' },
      }),
      createOpportunity: async () => ({ id: 'opportunity-1' }),
    } as never,
    execution: {
      list: async () => [],
      status: async () => ({ storage: { state: 'ready', detail: 'ready' }, jobsWorker: 'inline' }),
    } as never,
    provider: { status: async () => ({}) } as never,
    digital,
    scheduler,
    notifications: {
      create: async (input) => {
        notifications.push({ dedupeKey: input.dedupeKey, title: input.title });
        return { notification: null, deduplicated: false, suppressed: false };
      },
    },
    bus,
    now: () => new Date(NOW),
  });
});

afterEach(() => {
  db.close();
});

async function organisation() {
  return operations.createOrganisation(OWNER, {
    name: 'A E External Labs',
    industry: 'Software',
    country: 'Nigeria',
    currency: 'NGN',
    stage: 'solo',
    objectives: ['Ingest verified analytics'],
  });
}

describe('growth external integrations', () => {
  it('refuses to connect a source when Google is not verified', async () => {
    googleReady = false;
    const org = await organisation();
    await expect(
      service.connectExternalSource(OWNER, org.id, {
        provider: 'google_analytics_4',
        propertyRef: 'properties/123',
      }),
    ).rejects.toThrow(/not connected|not verified/i);
    expect(await service.externalSources(OWNER, org.id)).toHaveLength(0);
  });

  it('connects only after a real GA4 report and records read-only scopes', async () => {
    const org = await organisation();
    const connection = await service.connectExternalSource(OWNER, org.id, {
      provider: 'google_analytics_4',
      propertyRef: '123',
    });
    expect(connection.status).toBe('connected');
    expect(connection.propertyLabel).toBe('A E Website');
    expect(connection.scopes).toContain('https://www.googleapis.com/auth/analytics.readonly');
    expect(analyticsCalls).toBeGreaterThanOrEqual(2);
    expect(events).toContain('growth.external.connected');
    const sources = await service.externalSources(OWNER, org.id);
    expect(sources[0]?.state).toBe('unverified');
  });

  it('syncs GA4 observations, deduplicates repeated runs and aggregates metrics', async () => {
    const org = await organisation();
    const connection = await service.connectExternalSource(OWNER, org.id, {
      provider: 'google_analytics_4',
      propertyRef: 'properties/123',
    });
    const first = await service.syncExternalSource(OWNER, connection.id, {
      startDate: '2026-12-01',
      endDate: '2026-12-07',
    });
    expect(first.status).toBe('completed');
    expect(first.recordsWritten).toBe(12);
    expect(first.recordsDeduplicated).toBe(0);
    const second = await service.syncExternalSource(OWNER, connection.id, {
      startDate: '2026-12-01',
      endDate: '2026-12-07',
    });
    expect(second.recordsWritten).toBe(0);
    expect(second.recordsDeduplicated).toBe(12);
    const analytics = await service.externalAnalytics(OWNER, org.id);
    const sessions = analytics.metrics.filter((entry) => entry.metric === 'sessions');
    expect(sessions).toHaveLength(3);
    expect(sessions.find((entry) => entry.section === 'traffic')?.value).toBe(15);
    expect(sessions.find((entry) => entry.section === 'acquisition')?.value).toBe(9);
    expect(sessions.find((entry) => entry.section === 'landing_pages')?.value).toBe(6);
    expect(sessions.every((entry) => entry.sampleCount === 1)).toBe(true);
    expect(sessions.every((entry) => entry.verification === 'provider_reported')).toBe(true);
    expect(sessions.some((entry) => entry.value === 30)).toBe(false);
    expect(analytics.sources[0]?.state).toBe('verified');
  });

  it('syncs Search Console metrics and derives ctr from stored clicks and impressions', async () => {
    const org = await organisation();
    const connection = await service.connectExternalSource(OWNER, org.id, {
      provider: 'google_search_console',
      propertyRef: 'https://ae.example/',
    });
    const run = await service.syncExternalSource(OWNER, connection.id, {
      startDate: '2026-12-01',
      endDate: '2026-12-07',
    });
    expect(run.status).toBe('completed');
    expect(run.recordsWritten).toBe(20);
    expect(searchCalls).toBeGreaterThanOrEqual(6);
    const analytics = await service.externalAnalytics(OWNER, org.id);
    const clicks = analytics.metrics.filter((entry) => entry.metric === 'clicks');
    const totalCtr = analytics.metrics.find(
      (entry) => entry.metric === 'ctr' && entry.section === 'search_totals',
    );
    const queryCtr = analytics.metrics.find(
      (entry) => entry.metric === 'ctr' && entry.section === 'search_queries',
    );
    expect(clicks.find((entry) => entry.section === 'search_totals')?.value).toBe(10);
    expect(clicks.find((entry) => entry.section === 'search_queries')?.value).toBe(6);
    expect(clicks.some((entry) => entry.value === 34)).toBe(false);
    expect(totalCtr?.value).toBeCloseTo(10 / 100, 6);
    expect(queryCtr?.value).toBeCloseTo(6 / 50, 6);
    expect(totalCtr?.aggregation).toBe('ratio');
  });

  it('records a failed run honestly when every provider section fails', async () => {
    const org = await organisation();
    const connection = await service.connectExternalSource(OWNER, org.id, {
      provider: 'google_analytics_4',
      propertyRef: 'properties/123',
    });
    reportFails = true;
    const run = await service.syncExternalSource(OWNER, connection.id, {
      startDate: '2026-12-01',
      endDate: '2026-12-07',
    });
    expect(run.status).toBe('failed');
    expect(run.errorCode).toBe('provider_sync_failed');
    expect(run.recordsWritten).toBe(0);
    const sources = await service.externalSources(OWNER, org.id);
    expect(sources[0]?.state).toBe('error');
    expect(events).toContain('growth.sync.failed');
  });

  it('keeps connections owner-scoped and blocks sync after disconnect', async () => {
    const org = await organisation();
    const connection = await service.connectExternalSource(OWNER, org.id, {
      provider: 'google_analytics_4',
      propertyRef: 'properties/123',
    });
    await expect(service.verifyExternalSource(OTHER, connection.id)).rejects.toThrow(/not found/i);
    await expect(service.syncExternalSource(OTHER, connection.id)).rejects.toThrow(/not found/i);
    const disconnected = await service.disconnectExternalSource(OWNER, connection.id);
    expect(disconnected.status).toBe('revoked');
    await expect(
      service.syncExternalSource(OWNER, connection.id, {
        startDate: '2026-12-01',
        endDate: '2026-12-07',
      }),
    ).rejects.toThrow(/disconnected/i);
    const sources = await service.externalSources(OWNER, org.id);
    expect(sources[0]?.state).toBe('disconnected');
  });

  it('marks a source as error when revalidation fails without deleting stored observations', async () => {
    const org = await organisation();
    const connection = await service.connectExternalSource(OWNER, org.id, {
      provider: 'google_analytics_4',
      propertyRef: 'properties/123',
    });
    await service.syncExternalSource(OWNER, connection.id, {
      startDate: '2026-12-01',
      endDate: '2026-12-07',
    });
    reportFails = true;
    const verification = await service.verifyExternalSource(OWNER, connection.id);
    expect(verification.verified).toBe(false);
    expect(verification.connection.status).toBe('error');
    const analytics = await service.externalAnalytics(OWNER, org.id);
    expect(analytics.metrics.some((entry) => entry.metric === 'sessions')).toBe(true);
  });
});

async function seedSessions(
  ownerId: string,
  organisationId: string,
  connectionId: string,
  start: string,
  days: number,
  value: number,
) {
  for (let index = 0; index < days; index += 1) {
    const date = new Date(`${start}T00:00:00.000Z`);
    date.setUTCDate(date.getUTCDate() + index);
    const period = date.toISOString().slice(0, 10);
    await repository.insertExternalObservation(ownerId, {
      id: `obs-${connectionId}-${period}-${value}`,
      ownerId,
      organisationId,
      connectionId,
      provider: 'google_analytics_4',
      metric: 'sessions',
      value,
      unit: 'sessions',
      currency: null,
      dimensions: { date: period },
      periodStart: period,
      periodEnd: period,
      observedAt: NOW,
      providerRef: `ga4:${connectionId}:traffic:${period}`,
      verificationStatus: 'provider_reported',
      sourceMetadata: { section: 'traffic' },
      dedupeKey: `dedupe-${connectionId}-${period}-${value}`,
      createdAt: NOW,
    });
  }
}

describe('growth continuous intelligence', () => {
  it('creates, pauses, resumes and cancels a per-connection schedule', async () => {
    const org = await organisation();
    const connection = await service.connectExternalSource(OWNER, org.id, {
      provider: 'google_analytics_4',
      propertyRef: 'properties/123',
    });
    const schedule = await service.upsertExternalSchedule(OWNER, connection.id, {
      intervalMinutes: 60,
    });
    expect(schedule.state).toBe('active');
    expect(schedule.intervalMinutes).toBe(60);
    expect(schedules[0]?.payload.connectionId).toBe(connection.id);
    expect(schedules[0]?.jobType).toBe('growth.integration.sync');
    expect(await service.externalSchedules(OWNER, org.id)).toHaveLength(1);

    expect((await service.pauseExternalSchedule(OWNER, connection.id)).state).toBe('paused');
    expect((await service.resumeExternalSchedule(OWNER, connection.id)).state).toBe('active');
    await service.disconnectExternalSource(OWNER, connection.id);
    expect(schedules[0]?.status).toBe('cancelled');
    await expect(
      service.upsertExternalSchedule(OTHER, connection.id, { intervalMinutes: 60 }),
    ).rejects.toThrow(/not found/i);
  });

  it('prevents overlapping syncs and recovers a stale running run', async () => {
    const org = await organisation();
    const connection = await service.connectExternalSource(OWNER, org.id, {
      provider: 'google_analytics_4',
      propertyRef: 'properties/123',
    });
    const at = NOW;
    await repository.createExternalSyncRun(OWNER, {
      id: 'running-now',
      ownerId: OWNER,
      organisationId: org.id,
      connectionId: connection.id,
      provider: 'google_analytics_4',
      mode: 'scheduled',
      status: 'running',
      rangeStart: '2026-12-01',
      rangeEnd: '2026-12-07',
      recordsRead: 0,
      recordsWritten: 0,
      recordsDeduplicated: 0,
      partial: false,
      errorCode: null,
      errorDetail: null,
      warnings: [],
      startedAt: at,
      completedAt: null,
      createdAt: at,
    });
    await expect(
      service.syncExternalSource(OWNER, connection.id, {
        startDate: '2026-12-01',
        endDate: '2026-12-07',
      }),
    ).rejects.toBeInstanceOf(GrowthSyncBusyError);

    const search = await service.connectExternalSource(OWNER, org.id, {
      provider: 'google_search_console',
      propertyRef: 'https://ae.example/',
    });
    await repository.createExternalSyncRun(OWNER, {
      id: 'stale-running',
      ownerId: OWNER,
      organisationId: org.id,
      connectionId: search.id,
      provider: 'google_search_console',
      mode: 'scheduled',
      status: 'running',
      rangeStart: '2026-12-01',
      rangeEnd: '2026-12-07',
      recordsRead: 0,
      recordsWritten: 0,
      recordsDeduplicated: 0,
      partial: false,
      errorCode: null,
      errorDetail: null,
      warnings: [],
      startedAt: '2026-12-08T08:00:00.000Z',
      completedAt: null,
      createdAt: '2026-12-08T08:00:00.000Z',
    });
    const run = await service.syncExternalSource(OWNER, search.id, {
      startDate: '2026-12-01',
      endDate: '2026-12-07',
    });
    expect(run.status).toBe('completed');
    const runs = await service.externalSyncRuns(OWNER, search.id, 10);
    expect(runs.some((entry) => entry.id === 'stale-running' && entry.status === 'failed')).toBe(
      true,
    );
  });

  it('pauses schedules and preserves observations when the provider token expires', async () => {
    const org = await organisation();
    const connection = await service.connectExternalSource(OWNER, org.id, {
      provider: 'google_analytics_4',
      propertyRef: 'properties/123',
    });
    await service.syncExternalSource(OWNER, connection.id, {
      startDate: '2026-12-01',
      endDate: '2026-12-07',
    });
    await service.upsertExternalSchedule(OWNER, connection.id, { intervalMinutes: 60 });
    accountExpired = true;
    await expect(
      service.syncExternalSource(OWNER, connection.id, {
        startDate: '2026-12-01',
        endDate: '2026-12-07',
      }),
    ).rejects.toThrow(/not connected|not verified|expired/i);
    expect(schedules[0]?.status).toBe('paused');
    const sources = await service.externalSources(OWNER, org.id);
    expect(sources[0]?.health.state).toBe('token_expired');
    const analytics = await service.externalAnalytics(OWNER, org.id);
    expect(analytics.metrics.some((entry) => entry.metric === 'sessions')).toBe(true);
  });

  it('processes a bounded backfill in resumable chunks and deduplicates repeats', async () => {
    const org = await organisation();
    const connection = await service.connectExternalSource(OWNER, org.id, {
      provider: 'google_analytics_4',
      propertyRef: 'properties/123',
    });
    const backfill = await service.startExternalBackfill(OWNER, connection.id, {
      startDate: '2026-11-01',
      endDate: '2026-12-07',
      chunkDays: 20,
    });
    expect(backfill.status).toBe('queued');
    expect(queuedJobs[0]?.jobType).toBe('growth.integration.backfill');
    const first = await service.runBackfillStep(OWNER, backfill.id);
    expect(first.complete).toBe(false);
    expect(first.backfill.completedDays).toBe(20);
    expect(first.backfill.cursorDate).toBe('2026-11-21');
    reportFails = true;
    await expect(service.runBackfillStep(OWNER, backfill.id)).rejects.toThrow();
    const failed = await service.externalBackfill(OWNER, backfill.id);
    expect(failed.status).toBe('failed');
    expect(failed.cursorDate).toBe('2026-11-21');
    reportFails = false;
    await service.resumeExternalBackfill(OWNER, backfill.id);
    const resumed = await service.runBackfillStep(OWNER, backfill.id);
    expect(resumed.complete).toBe(true);
    expect(resumed.backfill.status).toBe('completed');
    expect(resumed.backfill.completedDays).toBe(37);
    expect(
      queuedJobs.filter((entry) => entry.jobType === 'growth.integration.backfill').length,
    ).toBeGreaterThanOrEqual(3);
  });

  it('detects evidence-backed findings, deduplicates analysis and converts a recommendation', async () => {
    const org = await organisation();
    const connection = await service.connectExternalSource(OWNER, org.id, {
      provider: 'google_analytics_4',
      propertyRef: 'properties/123',
    });
    await seedSessions(OWNER, org.id, connection.id, '2026-10-14', 25, 10);
    await seedSessions(OWNER, org.id, connection.id, '2026-11-11', 25, 20);
    const first = await service.detectExternalFindings(OWNER, org.id, {
      days: 28,
      comparisonDays: 28,
      minChangePercent: 0.1,
    });
    expect(first.created).toHaveLength(1);
    const finding = first.created[0]!;
    expect(finding.metric).toBe('sessions');
    expect(finding.previousValue).toBe(250);
    expect(finding.currentValue).toBe(500);
    expect(finding.changePercent).toBe(1);
    expect(finding.confidence).toBe('strong');
    expect(finding.evidenceQuality).toBe('provider_reported');
    expect(finding.evidence.observationIds).toBeTruthy();
    expect(notifications.some((entry) => entry.dedupeKey === `growth-finding:${finding.id}`)).toBe(
      true,
    );
    const second = await service.detectExternalFindings(OWNER, org.id, {
      days: 28,
      comparisonDays: 28,
      minChangePercent: 0.1,
    });
    expect(second.created).toHaveLength(0);

    const recommendation = await service.createExternalRecommendation(OWNER, finding.id, {
      actionType: 'growth_experiment',
    });
    expect(recommendation.evidence.join(' ')).toContain('sessions');
    expect(recommendation.uncertainty).toMatch(/causation|statistical/i);
    const converted = await service.convertExternalRecommendation(OWNER, recommendation.id);
    expect(converted.status).toBe('converted');
    expect(converted.convertedRefType).toBe('growth_experiment');
    expect(converted.convertedRefId).toBeTruthy();
    const experiments = (await service.overview(OWNER, org.id)).experiments;
    expect(experiments.some((entry) => entry.id === converted.convertedRefId)).toBe(true);
  });

  it('converts a research recommendation through the business intelligence service', async () => {
    const org = await organisation();
    const connection = await service.connectExternalSource(OWNER, org.id, {
      provider: 'google_analytics_4',
      propertyRef: 'properties/123',
    });
    await seedSessions(OWNER, org.id, connection.id, '2026-10-14', 25, 10);
    await seedSessions(OWNER, org.id, connection.id, '2026-11-11', 25, 20);
    const result = await service.detectExternalFindings(OWNER, org.id, { days: 28 });
    const recommendation = await service.createExternalRecommendation(
      OWNER,
      result.created[0]!.id,
      { actionType: 'research_request' },
    );
    const converted = await service.convertExternalRecommendation(OWNER, recommendation.id, {
      workspaceId: 'workspace-1',
    });
    expect(converted.convertedRefType).toBe('business_research');
    expect(converted.convertedRefId).toBe('research-1');
  });
});
