import { describe, expect, it } from 'vitest';

import type { DocumentRepository } from '@/lib/modules/documents';
import type { GoogleIntegrationService } from '@/lib/modules/google';
import type { GoogleRepository } from '@/lib/modules/google/repository';
import {
  createGoogleDigitalService,
  googleDigitalCapabilityContext,
} from '@/lib/modules/google-digital';
import type {
  DigitalRequest,
  DigitalRawResponse,
  DigitalTransport,
} from '@/lib/modules/google-digital/http';
import type { DigitalProviderId, DigitalStatus } from '@/lib/modules/google-digital/types';
import type {
  DigitalVerificationRecord,
  DigitalVerificationRepository,
} from '@/lib/modules/google-digital/repository';

const ANALYTICS_SCOPE = 'https://www.googleapis.com/auth/analytics.readonly';

function googleStatus(input: { connected: boolean; scopes?: string[]; email?: string | null }) {
  return {
    config: { configured: input.connected },
    account: {
      connected: input.connected,
      email: input.email ?? null,
      expired: false,
      revoked: false,
      scopes: input.scopes ?? [],
    },
    services: [],
    counts: { connected: 0, verified: 0, implemented: 0, needsSetup: 0 },
  };
}

function google(input: Parameters<typeof googleStatus>[0]): GoogleIntegrationService {
  return {
    status: () => Promise.resolve(googleStatus(input)),
    accessToken: () => Promise.resolve('oauth-access-token'),
  } as unknown as GoogleIntegrationService;
}

function repository() {
  return {
    getConnection: () => Promise.resolve(null),
    recordEvent: () => Promise.resolve(),
    saveService: () => Promise.resolve(),
    markConnectionVerified: () => Promise.resolve(),
  } as unknown as GoogleRepository;
}

function memoryVerifications() {
  const values = new Map<string, DigitalVerificationRecord>();
  const value: DigitalVerificationRepository = {
    get(ownerId, providerId) {
      return Promise.resolve(values.get(`${ownerId}:${providerId}`) ?? null);
    },
    list(ownerId) {
      return Promise.resolve([...values.values()].filter((record) => record.ownerId === ownerId));
    },
    save(record) {
      values.set(`${record.ownerId}:${record.providerId}`, record);
      return Promise.resolve();
    },
  };
  return { value, values };
}

function transport(body: unknown) {
  const requests: DigitalRequest[] = [];
  const value: DigitalTransport = {
    request(input): Promise<DigitalRawResponse> {
      requests.push(input);
      return Promise.resolve({
        status: 200,
        ok: true,
        contentType: 'application/json',
        header: () => null,
        text: () => Promise.resolve(JSON.stringify(body)),
      });
    },
  };
  return { value, requests };
}

function service(input: {
  connected: boolean;
  scopes?: string[];
  body?: unknown;
  verifications?: ReturnType<typeof memoryVerifications>;
  env?: Record<string, string | undefined>;
}) {
  const fakeTransport = transport(input.body ?? {});
  const verifications = input.verifications ?? memoryVerifications();
  const instance = createGoogleDigitalService({
    google: google({ connected: input.connected, scopes: input.scopes }),
    googleRepository: repository(),
    verificationRepository: verifications.value,
    transport: fakeTransport.value,
    documents: {} as DocumentRepository,
    env: (input.env ?? {}) as NodeJS.ProcessEnv,
  });
  return { instance, requests: fakeTransport.requests, verifications };
}

describe('Google digital service status', () => {
  it('reports honest unconfigured states without fabricating connections', async () => {
    const { instance } = service({
      connected: false,
      env: { GOOGLE_MAPS_API_KEY: 'AIza-test-maps-key' },
    });
    const status = await instance.status('owner');
    const youtube = status.providers.find((provider) => provider.id === 'youtube');
    const ads = status.providers.find((provider) => provider.id === 'ads');
    const maps = status.providers.find((provider) => provider.id === 'maps');
    expect(youtube?.connectionState).toBe('not_connected');
    expect(youtube?.verified).toBe(false);
    expect(ads?.connectionState).toBe('not_connected');
    expect(status.credentials.adsDeveloperToken.configured).toBe(false);
    expect(maps?.connectionState).toBe('connected_unverified');
    expect(status.readyOperations.filter((op) => op.provider === 'maps')).toHaveLength(4);
    expect(status.readyOperations.filter((op) => op.provider === 'ads')).toHaveLength(0);
  });

  it('treats a configured Ads API version as ready without a developer token', async () => {
    const { instance } = service({
      connected: true,
      scopes: ['https://www.googleapis.com/auth/adwords'],
      env: { GOOGLE_ADS_API_VERSION: 'v26' },
    });
    const status = await instance.status('owner');
    const ads = status.providers.find((provider) => provider.id === 'ads');
    expect(status.credentials.adsApiVersion).toBe('v26');
    expect(status.credentials.adsDeveloperToken.configured).toBe(false);
    expect(ads?.connectionState).toBe('connected_unverified');
    expect(status.readyOperations.filter((op) => op.provider === 'ads').length).toBeGreaterThan(0);
  });

  it('blocks Ads when the configured manager customer id is invalid', async () => {
    const { instance } = service({
      connected: true,
      scopes: ['https://www.googleapis.com/auth/adwords'],
      env: { GOOGLE_ADS_API_VERSION: 'v26', GOOGLE_ADS_LOGIN_CUSTOMER_ID: 'not-a-number' },
    });
    const status = await instance.status('owner');
    expect(status.credentials.adsApiVersion).toBeNull();
    expect(status.readyOperations.filter((op) => op.provider === 'ads')).toHaveLength(0);
  });

  it('blocks Ads without an explicit API version', async () => {
    const { instance } = service({
      connected: true,
      scopes: ['https://www.googleapis.com/auth/adwords'],
      env: {},
    });
    const status = await instance.status('owner');
    expect(status.readyOperations.filter((op) => op.provider === 'ads')).toHaveLength(0);
  });

  it('does not expose the Maps API key in status', async () => {
    const { instance } = service({
      connected: false,
      env: { GOOGLE_MAPS_API_KEY: 'AIza-super-secret-maps-key' },
    });
    const serialized = JSON.stringify(await instance.status('owner'));
    expect(serialized).not.toContain('AIza-super-secret-maps-key');
    expect(serialized).toContain('••••');
  });
});

describe('Google digital verification', () => {
  it('verifies Maps with a real Places call and persists the verified state', async () => {
    const verifications = memoryVerifications();
    const { instance, requests } = service({
      connected: false,
      env: { GOOGLE_MAPS_API_KEY: 'AIza-test-maps-key' },
      verifications,
      body: { places: [{ id: 'place-1', displayName: { text: 'Google Sydney' } }] },
    });
    const result = await instance.verify('owner', 'maps');
    expect(result.verified).toBe(true);
    expect(requests[0]!.url).toBe('https://places.googleapis.com/v1/places:searchText');
    const status = await instance.status('owner');
    expect(status.providers.find((provider) => provider.id === 'maps')?.verified).toBe(true);
  });
});

describe('Google digital reads', () => {
  it('runs a bounded GA4 report through OAuth and maps provider rows', async () => {
    const { instance, requests } = service({
      connected: true,
      scopes: [ANALYTICS_SCOPE],
      body: {
        dimensionHeaders: [{ name: 'date' }],
        metricHeaders: [{ name: 'sessions' }],
        rows: [{ dimensionValues: [{ value: '20260101' }], metricValues: [{ value: '12' }] }],
        rowCount: 1,
        metadata: { currencyCode: 'USD', timeZone: 'UTC' },
      },
    });
    const result = await instance.execute('owner', 'google.analytics.report', {
      propertyId: '123',
      startDate: '2026-01-01',
      endDate: '2026-01-31',
    });
    expect(result.verified).toBe(true);
    expect(result.output.report).toMatchObject({
      propertyId: '123',
      rows: [{ date: '20260101', sessions: 12 }],
    });
    expect(requests[0]!.url).toBe(
      'https://analyticsdata.googleapis.com/v1beta/properties/123:runReport',
    );
    expect(requests[0]!.headers?.authorization).toBe('Bearer oauth-access-token');
    expect(requests[0]!.body).toContain('"sessions"');
  });

  it('rejects a GA4 property id that is not numeric before calling Google', async () => {
    const { instance, requests } = service({ connected: true, scopes: [ANALYTICS_SCOPE] });
    await expect(
      instance.execute('owner', 'google.analytics.report', {
        propertyId: '../../secrets',
        startDate: '2026-01-01',
        endDate: '2026-01-31',
      }),
    ).rejects.toThrow(/numeric/i);
    expect(requests).toHaveLength(0);
  });
});

describe('Google digital Ads mutations', () => {
  it('reads back an approved budget change and reports financial delta', async () => {
    const bodies = [
      {
        results: [
          {
            campaignBudget: {
              resourceName: 'customers/123/campaignBudgets/9',
              amountMicros: '100',
            },
          },
        ],
      },
      { results: [{ customer: { currencyCode: 'USD', timeZone: 'UTC' } }] },
      { results: [{ resourceName: 'customers/123/campaignBudgets/9' }] },
      {
        results: [
          {
            campaignBudget: {
              resourceName: 'customers/123/campaignBudgets/9',
              amountMicros: '500',
            },
          },
        ],
      },
    ];
    const requests: DigitalRequest[] = [];
    const fake: DigitalTransport = {
      request(input): Promise<DigitalRawResponse> {
        requests.push(input);
        return Promise.resolve({
          status: 200,
          ok: true,
          contentType: 'application/json',
          header: () => null,
          text: () => Promise.resolve(JSON.stringify(bodies.shift() ?? {})),
        });
      },
    };
    const instance = createGoogleDigitalService({
      google: google({ connected: true, scopes: ['https://www.googleapis.com/auth/adwords'] }),
      googleRepository: repository(),
      verificationRepository: memoryVerifications().value,
      transport: fake,
      documents: {} as DocumentRepository,
      env: {
        GOOGLE_ADS_DEVELOPER_TOKEN: 'developer-token',
        GOOGLE_ADS_API_VERSION: 'v26',
      } as unknown as NodeJS.ProcessEnv,
    });
    const result = await instance.execute('owner', 'google.ads.budget.update', {
      customerId: '123',
      budgetResourceName: 'customers/123/campaignBudgets/9',
      amountMicros: '500',
    });
    expect(result.verified).toBe(true);
    expect(result.untrusted).toBe(true);
    expect(result.limitations[0]).toContain('untrusted data');
    expect(result.output.financialImpact).toEqual({
      previousMicros: '100',
      newMicros: '500',
      deltaMicros: '400',
    });
    expect(requests.some((request) => request.url.endsWith('/campaignBudgets:mutate'))).toBe(true);
    expect(requests[0]!.headers?.['developer-token']).toBe('developer-token');
  });
});

describe('Google digital capability context', () => {
  it('derives ready and verified providers from actual readiness', () => {
    const provider = (id: DigitalProviderId, ready: boolean, verified: boolean) => ({
      id,
      name: id,
      description: id,
      connectionState: verified ? ('connected' as const) : ('connected_unverified' as const),
      verified,
      verifiedAt: verified ? '2026-01-01T00:00:00.000Z' : null,
      missingScopes: [],
      runtimeAvailability: ready ? ('ready' as const) : ('blocked' as const),
      detail: '',
      services: [],
      operations: [],
      limitations: [],
    });
    const status = {
      providers: [provider('analytics', true, true), provider('ads', false, false)],
      readyOperations: [{ operation: 'google.analytics.report', provider: 'analytics' }],
      credentials: {
        adsDeveloperToken: { configured: false, masked: null, detail: '' },
        adsApiVersion: null,
        adsLoginCustomerId: null,
        mapsApiKey: { configured: false, masked: null, detail: '' },
      },
    } as unknown as DigitalStatus;
    const context = googleDigitalCapabilityContext(status);
    expect(context.readyProviderIds).toEqual(['analytics']);
    expect(context.verifiedProviderIds).toEqual(['analytics']);
    expect(context.readyOperationIds).toEqual(['google.analytics.report']);
  });
});
