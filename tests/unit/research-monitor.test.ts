// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { closeDatabase, getDatabase, resetDatabaseForTests } from '@/lib/db';
import {
  createMonitoringRepository,
  createMonitoringService,
  createResearchService,
  resetMonitoringRepositoryForTests,
  resetMonitoringServiceForTests,
  resetResearchLimitsForTests,
  resetResearchRepositoryForTests,
  resetResearchServiceForTests,
  type FetchedPage,
  type MonitoringJobsPort,
  type SearchProvider,
  type SearchProviderStatus,
} from '@/lib/modules/research';
import type { CreateScheduleInput, JobSchedule } from '@/lib/modules/jobs/types';
import type { KnowledgeSearchResult } from '@/lib/modules/knowledge';
import type { WaterflowEnvelope } from '@/lib/modules/waterflow';

const OWNER = 'owner-monitor';
const URL = 'https://example.com/market-report';

function providerStatus(): SearchProviderStatus {
  return {
    id: 'tavily',
    displayName: 'Test Search',
    state: 'verified',
    configured: true,
    verified: true,
    available: true,
    detail: 'Test provider verified.',
    missing: [],
    limits: { maxResultsPerQuery: 5, timeoutMs: 5_000 },
  };
}

function provider(): SearchProvider {
  return {
    id: 'tavily',
    displayName: 'Test Search',
    status: () => Promise.resolve(providerStatus()),
    verify: () => Promise.resolve(providerStatus()),
    search: () =>
      Promise.resolve([
        {
          url: URL,
          title: 'Market report',
          snippet: 'A public market report.',
          publishedAt: '2026-01-01T00:00:00.000Z',
          publisher: 'example.com',
        },
      ]),
  };
}

function knowledge(): { search(): Promise<KnowledgeSearchResult> } {
  return {
    search: () =>
      Promise.resolve({
        query: 'q',
        hits: [],
        conflicts: [],
        sources: [],
        embeddings: { operational: false, detail: 'not configured' },
        total: 0,
      }),
  };
}

function page(contentHash: string, text: string): FetchedPage {
  return {
    requestedUrl: URL,
    finalUrl: URL,
    contentType: 'text/html',
    retrievedAt: new Date().toISOString(),
    contentChars: text.length,
    title: 'Market report',
    description: null,
    publisher: 'example.com',
    publishedAt: '2026-01-01T00:00:00.000Z',
    updatedAt: null,
    canonicalUrl: URL,
    text,
    excerpt: text,
    contentHash,
    suspiciousContent: false,
  };
}

const jobs: MonitoringJobsPort = {
  createSchedule: (_ownerId: string, _input: CreateScheduleInput) =>
    Promise.resolve({ id: 'schedule-1', nextRunAt: '2026-02-01T00:00:00.000Z' } as JobSchedule),
  updateSchedule: (_ownerId: string, id: string) =>
    Promise.resolve({ id, nextRunAt: '2026-02-01T00:00:00.000Z' } as JobSchedule),
  pauseSchedule: (_ownerId: string, id: string) =>
    Promise.resolve({ id, status: 'paused' } as JobSchedule),
  resumeSchedule: (_ownerId: string, id: string) =>
    Promise.resolve({ id, status: 'active', nextRunAt: '2026-02-01T00:00:00.000Z' } as JobSchedule),
  cancelSchedule: (_ownerId: string, id: string) =>
    Promise.resolve({ id, status: 'cancelled' } as JobSchedule),
};

let published: WaterflowEnvelope[];

const bus = {
  publish: (envelope: WaterflowEnvelope) => {
    published.push(envelope);
    return Promise.resolve(true);
  },
  subscribe: () => () => undefined,
  listenerCount: () => 0,
};

beforeEach(() => {
  resetDatabaseForTests();
  resetMonitoringRepositoryForTests();
  resetMonitoringServiceForTests();
  resetResearchRepositoryForTests();
  resetResearchServiceForTests();
  resetResearchLimitsForTests();
  getDatabase();
  published = [];
});

afterEach(() => {
  closeDatabase();
});

describe('research monitoring', () => {
  it('records new and changed sources across runs without claiming false change', async () => {
    let version = 1;
    const research = createResearchService({
      knowledge: knowledge(),
      searchProvider: provider(),
      bus,
      pageFetcher: () =>
        Promise.resolve(
          page(
            `hash-v${version}`,
            version === 1
              ? 'The global market size reached 10 billion dollars in 2026. Analysts expect the market to grow to 20 billion dollars by 2030.'
              : 'The global market size reached 12 billion dollars in 2026. Analysts expect the market to grow to 24 billion dollars by 2030.',
          ),
        ),
    });
    const monitoring = createMonitoringService({
      repository: createMonitoringRepository(),
      research,
      jobs,
      bus,
    });
    const created = await monitoring.create(OWNER, {
      objective: 'Track the global market size and growth announcements.',
      mode: 'hybrid',
      schedule: { cadence: 'manual' },
    });
    expect(created.scheduleId).toBeNull();
    expect(created.cadence).toBe('manual');

    const first = await monitoring.run(OWNER, created.id);
    expect(first.run.newSourceCount).toBe(1);
    expect(first.run.updatedSourceCount).toBe(0);
    expect(first.monitor.lastResearchId).toBe(first.run.researchId);
    expect(first.monitor.lastChangeSummary).toContain('new source');
    const firstDiscovery = (await monitoring.get(OWNER, created.id))?.discoveries[0];
    expect(firstDiscovery?.isNew).toBe(true);
    expect(firstDiscovery?.changeKind).toBe('new_source');

    version = 2;
    const second = await monitoring.run(OWNER, created.id);
    expect(second.run.newSourceCount).toBe(0);
    expect(second.run.updatedSourceCount).toBe(1);
    const discoveries = (await monitoring.get(OWNER, created.id))?.discoveries ?? [];
    expect(discoveries.some((item) => item.changeKind === 'updated_source')).toBe(true);

    const third = await monitoring.run(OWNER, created.id);
    expect(third.run.newSourceCount).toBe(0);
    expect(third.run.updatedSourceCount).toBe(0);
    expect(third.run.changeSummary).toContain('No new public information');
    expect(published.some((event) => event.topic === 'research.monitor.change.detected')).toBe(
      true,
    );

    await monitoring.remove(OWNER, created.id);
    expect(await monitoring.get(OWNER, created.id)).toBeNull();
  });

  it('pauses, resumes and archives a scheduled monitor explicitly', async () => {
    const monitoring = createMonitoringService({
      repository: createMonitoringRepository(),
      research: createResearchService({ knowledge: knowledge(), searchProvider: provider(), bus }),
      jobs,
      bus,
    });
    const created = await monitoring.create(OWNER, {
      objective: 'Track a public topic daily.',
      schedule: { cadence: 'daily' },
    });
    expect(created.scheduleId).toBe('schedule-1');
    expect(created.nextRunAt).toBe('2026-02-01T00:00:00.000Z');
    expect((await monitoring.status(OWNER)).active).toBe(1);

    const paused = await monitoring.pause(OWNER, created.id);
    expect(paused.status).toBe('paused');
    expect(paused.nextRunAt).toBeNull();
    expect((await monitoring.status(OWNER)).due).toBe(0);

    const resumed = await monitoring.resume(OWNER, created.id);
    expect(resumed.status).toBe('active');
    expect(resumed.nextRunAt).toBe('2026-02-01T00:00:00.000Z');

    await monitoring.remove(OWNER, created.id);
    expect(await monitoring.get(OWNER, created.id)).toBeNull();
  });

  it('keeps owner isolation and honest not-found behaviour', async () => {
    const monitoring = createMonitoringService({
      repository: createMonitoringRepository(),
      research: createResearchService({ knowledge: knowledge(), searchProvider: provider(), bus }),
      jobs,
      bus,
    });
    const created = await monitoring.create(OWNER, {
      objective: 'Track a public topic.',
      schedule: { cadence: 'manual' },
    });
    expect(await monitoring.get('other-owner', created.id)).toBeNull();
    await expect(monitoring.run('other-owner', created.id)).rejects.toThrow('not found');
  });
});
