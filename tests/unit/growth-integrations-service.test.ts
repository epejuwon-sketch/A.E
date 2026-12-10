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
  type GrowthOperationsService,
} from '@/lib/modules/growth-operations';
import type { WaterflowBus } from '@/lib/modules/waterflow/bus';

const OWNER = 'owner-growth-integrations';
const OTHER = 'other-growth-integrations';
const NOW = '2026-12-08T10:00:00.000Z';

let db: DatabaseSync;
let operations: BusinessOperationsService;
let service: GrowthOperationsService;
let googleReady: boolean;
let reportFails: boolean;
let analyticsCalls: number;
let searchCalls: number;
let events: string[];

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
      expired: false,
      revoked: false,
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
        missingScopes: [],
      },
      {
        id: 'search-console',
        name: 'Google Search Console',
        verified: googleReady,
        connectionState: googleReady ? 'connected' : 'unconfigured',
        missingScopes: [],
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

beforeEach(() => {
  db = openDatabase(':memory:');
  runMigrations(db);
  googleReady = true;
  reportFails = false;
  analyticsCalls = 0;
  searchCalls = 0;
  events = [];
  const operationsRepository = createBusinessOperationsRepository({ db, now: () => NOW });
  operations = createBusinessOperationsService({
    repository: operationsRepository,
    planningRepository: { list: async () => [] } as never,
    planning: { overview: async () => ({}) } as never,
    bus,
    now: () => new Date(NOW),
  });
  service = createGrowthOperationsService({
    repository: createGrowthOperationsRepository({ db, now: () => NOW }),
    operations,
    business: { overview: async () => ({ opportunities: [] }) } as never,
    execution: {
      list: async () => [],
      status: async () => ({ storage: { state: 'ready', detail: 'ready' }, jobsWorker: 'inline' }),
    } as never,
    provider: { status: async () => ({}) } as never,
    digital,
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
    expect(events).toContain('growth.external.sync.failed');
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
