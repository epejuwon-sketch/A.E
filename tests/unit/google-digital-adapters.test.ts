import { describe, expect, it } from 'vitest';

import { createAdsAdapter } from '@/lib/modules/google-digital/ads';
import { createMapsAdapter } from '@/lib/modules/google-digital/maps';
import {
  buildWebsiteReport,
  buildYouTubeReport,
  reportCsv,
} from '@/lib/modules/google-digital/reports';
import type {
  DigitalRequest,
  DigitalRawResponse,
  DigitalTransport,
} from '@/lib/modules/google-digital/http';
import { createYouTubeDataAdapter } from '@/lib/modules/google-digital/youtube';

function transport(body: unknown, status = 200) {
  const requests: DigitalRequest[] = [];
  const value: DigitalTransport = {
    request(input): Promise<DigitalRawResponse> {
      requests.push(input);
      return Promise.resolve({
        status,
        ok: status >= 200 && status < 300,
        contentType: 'application/json',
        header: () => null,
        text: () => Promise.resolve(JSON.stringify(body)),
      });
    },
  };
  return { transport: value, requests };
}

describe('Google digital adapters', () => {
  it('reads owner YouTube channels and maps provider statistics', async () => {
    const { transport: fake, requests } = transport({
      items: [
        {
          id: 'UC123',
          snippet: { title: 'A E', description: 'Channel', publishedAt: '2020-01-01' },
          contentDetails: { relatedPlaylists: { uploads: 'UU123' } },
          statistics: { viewCount: '10', subscriberCount: '5', videoCount: '2' },
        },
      ],
    });
    const adapter = createYouTubeDataAdapter(fake);
    const result = await adapter.channels('token', { maxResults: 1 });
    expect(result.items[0]).toMatchObject({
      id: 'UC123',
      title: 'A E',
      uploadsPlaylistId: 'UU123',
      statistics: { viewCount: 10, subscriberCount: 5, videoCount: 2 },
    });
    expect(requests[0]!.url).toContain('mine=true');
    expect(requests[0]!.headers?.authorization).toBe('Bearer token');
  });

  it('sends the Ads developer token and manager header on customer reads', async () => {
    const { transport: fake, requests } = transport({
      results: [
        {
          customer: {
            id: '123',
            descriptiveName: 'Owner account',
            currencyCode: 'USD',
            timeZone: 'America/New_York',
            status: 'ENABLED',
            manager: false,
          },
        },
      ],
    });
    const adapter = createAdsAdapter(fake);
    const result = await adapter.customer(
      {
        token: 'oauth-token',
        developerToken: 'developer-token',
        loginCustomerId: '999',
        version: 'v26',
      },
      '123',
    );
    expect(result).toMatchObject({
      customerId: '123',
      currencyCode: 'USD',
      timeZone: 'America/New_York',
    });
    expect(requests[0]!.url).toBe(
      'https://googleads.googleapis.com/v26/customers/123/googleAds:search',
    );
    expect(requests[0]!.headers?.['developer-token']).toBe('developer-token');
    expect(requests[0]!.headers?.['login-customer-id']).toBe('999');
    expect(requests[0]!.body).toContain('FROM customer');
  });

  it('omits the optional Ads developer token when none is configured', async () => {
    const { transport: fake, requests } = transport({
      results: [{ customer: { id: '123', currencyCode: 'USD' } }],
    });
    const adapter = createAdsAdapter(fake);
    await adapter.customer(
      {
        token: 'oauth-token',
        developerToken: null,
        loginCustomerId: null,
        version: 'v26',
      },
      '123',
    );
    expect(requests[0]!.headers?.['developer-token']).toBeUndefined();
    expect(requests[0]!.headers?.['login-customer-id']).toBeUndefined();
  });

  it('uses a server-only Maps key header and never puts the key in the URL', async () => {
    const { transport: fake, requests } = transport({
      places: [
        {
          id: 'place-1',
          displayName: { text: 'A E Cafe' },
          formattedAddress: '1 Example Street',
          location: { latitude: 6.5, longitude: 3.4 },
          types: ['cafe'],
          photos: [{ name: 'places/place-1/photos/1', widthPx: 100, heightPx: 80 }],
        },
      ],
    });
    const adapter = createMapsAdapter(fake);
    const result = await adapter.searchText('AIza-test-key', {
      query: 'cafe',
      maxResultCount: 1,
    });
    expect(result[0]).toMatchObject({
      placeId: 'place-1',
      displayName: 'A E Cafe',
      latitude: 6.5,
      photos: [{ widthPx: 100, heightPx: 80 }],
    });
    expect(requests[0]!.url).toBe('https://places.googleapis.com/v1/places:searchText');
    expect(requests[0]!.headers?.['X-Goog-Api-Key']).toBe('AIza-test-key');
    expect(requests[0]!.url).not.toContain('AIza-test-key');
  });

  it('sends Geocoding v4 key material in a header and maps v4 results', async () => {
    const { transport: fake, requests } = transport({
      results: [
        {
          placeId: 'place-9',
          formattedAddress: '1 Example Street',
          location: { latitude: 6.5, longitude: 3.4 },
          types: ['street_address'],
        },
      ],
    });
    const adapter = createMapsAdapter(fake);
    const result = await adapter.geocode('AIza-test-key', '1 Example Street');
    expect(result[0]).toMatchObject({
      placeId: 'place-9',
      displayName: '1 Example Street',
      latitude: 6.5,
      longitude: 3.4,
      types: ['street_address'],
    });
    expect(requests[0]!.url).toBe(
      'https://geocode.googleapis.com/v4/geocode/address/1%20Example%20Street',
    );
    expect(requests[0]!.headers?.['X-Goog-Api-Key']).toBe('AIza-test-key');
    expect(requests[0]!.headers?.['X-Goog-FieldMask']).toContain('results.placeId');
    expect(requests[0]!.url).not.toContain('AIza-test-key');
  });

  it('builds a report with sources, periods and evidence limitations', () => {
    const report = buildWebsiteReport({
      analytics: {
        propertyId: '123',
        startDate: '2026-01-01',
        endDate: '2026-01-31',
        dimensions: ['sessionDefaultChannelGroup'],
        metrics: ['sessions'],
        rows: [
          { sessionDefaultChannelGroup: 'Organic Search', sessions: 12 },
          { sessionDefaultChannelGroup: '=HYPERLINK("https://example.test")', sessions: 1 },
        ],
        rowCount: 2,
        currencyCode: 'USD',
        timeZone: 'UTC',
        dataFreshness: null,
        sampling: null,
        observedAt: '2026-02-01T00:00:00.000Z',
        limitations: ['GA4 rows are provider data.'],
      },
      search: {
        siteUrl: 'https://example.com/',
        startDate: '2026-01-01',
        endDate: '2026-01-31',
        dimensions: ['query'],
        rows: [{ keys: ['a e'], clicks: 3, impressions: 10, ctr: 0.3, position: 4.2 }],
        responseAggregationType: 'auto',
        observedAt: '2026-02-01T00:00:00.000Z',
        limitations: ['Search rows are provider data.'],
      },
    });
    expect(report.version).toMatch(/^[a-f0-9]{12}$/);
    expect(report.untrusted).toBe(true);
    expect(report.markdown).toContain('GA4 property performance');
    expect(report.markdown).toContain('https://example.com/');
    expect(report.markdown).toContain('not treated as equivalent');
    expect(report.sources).toHaveLength(2);
    const csv = reportCsv(report);
    expect(csv).toContain('"sessions"');
    expect(csv).toContain('"Organic Search"');
    expect(csv).toContain(`"'=HYPERLINK(""https://example.test"")"`);
    expect(csv).not.toContain('|');
  });

  it('records the exact YouTube Analytics period on the report source', () => {
    const report = buildYouTubeReport({
      channel: {
        id: 'UC123',
        title: 'A E',
        description: '',
        publishedAt: null,
        thumbnailUrl: null,
        uploadsPlaylistId: null,
        statistics: {
          viewCount: 10,
          subscriberCount: null,
          hiddenSubscriberCount: true,
          videoCount: 2,
        },
        observedAt: '2026-02-01T00:00:00.000Z',
      },
      analytics: {
        columns: ['day', 'views'],
        rows: [['2026-01-01', 12]],
        rowCount: 1,
        nextPageToken: null,
      },
      period: { startDate: '2026-01-01', endDate: '2026-01-31' },
    });
    expect(report.sources[0]?.period).toEqual({ startDate: '2026-01-01', endDate: '2026-01-31' });
    expect(report.untrusted).toBe(true);
    expect(report.markdown).toContain('Hidden by provider');
  });

  it('deduplicates identical report content by a stable version', () => {
    const input = {
      analytics: {
        propertyId: '123',
        startDate: '2026-01-01',
        endDate: '2026-01-31',
        dimensions: ['date'],
        metrics: ['sessions'],
        rows: [{ date: '20260101', sessions: 12 }],
        rowCount: 1,
        currencyCode: 'USD',
        timeZone: 'UTC',
        dataFreshness: null,
        sampling: null,
        observedAt: '2026-02-01T00:00:00.000Z',
        limitations: [],
      },
      search: {
        siteUrl: 'https://example.com/',
        startDate: '2026-01-01',
        endDate: '2026-01-31',
        dimensions: ['query'],
        rows: [{ keys: ['a e'], clicks: 3, impressions: 10, ctr: 0.3, position: 4.2 }],
        responseAggregationType: 'auto',
        observedAt: '2026-02-01T00:00:00.000Z',
        limitations: [],
      },
    };
    expect(buildWebsiteReport(input).version).toBe(buildWebsiteReport(input).version);
  });
});
