import { requestDigitalJson, type DigitalTransport } from '../http';
import type {
  SearchPerformanceReport,
  SearchProperty,
  SearchSitemap,
  SearchUrlInspection,
} from '../types';

const WEBMASTERS = 'https://www.googleapis.com/webmasters/v3';
const INSPECTION = 'https://searchconsole.googleapis.com/v1/urlInspection/index:inspect';

interface SitesResponse {
  siteEntry?: { siteUrl?: string; permissionLevel?: string }[];
}

interface QueryResponse {
  rows?: {
    keys?: string[];
    clicks?: number;
    impressions?: number;
    ctr?: number;
    position?: number;
  }[];
  responseAggregationType?: string;
}

interface InspectionResponse {
  inspectionResult?: {
    indexStatusResult?: {
      verdict?: string;
      coverageState?: string;
      indexingState?: string;
      robotsTxtState?: string;
      pageFetchState?: string;
      lastCrawlTime?: string;
      googleCanonical?: string;
      userCanonical?: string;
    };
  };
}

interface SitemapsResponse {
  sitemap?: {
    path?: string;
    type?: string;
    lastSubmitted?: string;
    isPending?: boolean;
    isSitemapsIndex?: boolean;
    lastDownloaded?: string;
    warnings?: string;
    errors?: string;
    contents?: { type?: string; submitted?: string; indexed?: string }[];
  }[];
}

function sitemap(value: NonNullable<SitemapsResponse['sitemap']>[number]): SearchSitemap {
  return {
    path: value.path ?? '',
    type: value.type ?? null,
    lastSubmitted: value.lastSubmitted ?? null,
    isPending: value.isPending === true,
    isSitemapsIndex: value.isSitemapsIndex === true,
    lastDownloaded: value.lastDownloaded ?? null,
    warnings: value.warnings === undefined ? null : Number(value.warnings),
    errors: value.errors === undefined ? null : Number(value.errors),
    contents: (value.contents ?? []).map((entry) => ({
      type: entry.type ?? null,
      submitted: entry.submitted === undefined ? null : Number(entry.submitted),
      indexed: entry.indexed === undefined ? null : Number(entry.indexed),
    })),
  };
}

export interface SearchConsoleAdapter {
  properties(token: string): Promise<SearchProperty[]>;
  performance(
    token: string,
    input: {
      siteUrl: string;
      startDate: string;
      endDate: string;
      dimensions: string[];
      rowLimit: number;
      startRow?: number;
      searchType?: 'web' | 'image' | 'video' | 'news' | 'discover' | 'googleNews';
    },
  ): Promise<SearchPerformanceReport>;
  inspectUrl(
    token: string,
    input: { siteUrl: string; inspectionUrl: string },
  ): Promise<SearchUrlInspection>;
  sitemaps(token: string, siteUrl: string): Promise<SearchSitemap[]>;
  submitSitemap(
    token: string,
    input: { siteUrl: string; feedpath: string },
  ): Promise<SearchSitemap>;
  deleteSitemap(token: string, input: { siteUrl: string; feedpath: string }): Promise<void>;
}

export function createSearchConsoleAdapter(transport: DigitalTransport): SearchConsoleAdapter {
  async function properties(token: string) {
    const response = await requestDigitalJson<SitesResponse>(
      transport,
      {
        method: 'GET',
        url: `${WEBMASTERS}/sites`,
        headers: { authorization: `Bearer ${token}` },
      },
      'google-search-console',
    );
    return (response.siteEntry ?? []).map((site) => ({
      siteUrl: site.siteUrl ?? '',
      permissionLevel: site.permissionLevel ?? null,
      observedAt: new Date().toISOString(),
    }));
  }

  async function performance(
    token: string,
    input: {
      siteUrl: string;
      startDate: string;
      endDate: string;
      dimensions: string[];
      rowLimit: number;
      startRow?: number;
      searchType?: 'web' | 'image' | 'video' | 'news' | 'discover' | 'googleNews';
    },
  ) {
    const body = {
      startDate: input.startDate,
      endDate: input.endDate,
      dimensions: input.dimensions,
      rowLimit: Math.min(5_000, Math.max(1, input.rowLimit)),
      ...(input.startRow ? { startRow: Math.max(0, input.startRow) } : {}),
      type: input.searchType ?? 'web',
      dataState: 'final',
    };
    const response = await requestDigitalJson<QueryResponse>(
      transport,
      {
        method: 'POST',
        url: `${WEBMASTERS}/sites/${encodeURIComponent(input.siteUrl)}/searchAnalytics/query`,
        headers: { authorization: `Bearer ${token}` },
        body: JSON.stringify(body),
      },
      'google-search-console',
    );
    return {
      siteUrl: input.siteUrl,
      startDate: input.startDate,
      endDate: input.endDate,
      dimensions: input.dimensions,
      rows: (response.rows ?? []).map((row) => ({
        keys: row.keys ?? [],
        clicks: row.clicks ?? 0,
        impressions: row.impressions ?? 0,
        ctr: row.ctr ?? 0,
        position: row.position ?? 0,
      })),
      responseAggregationType: response.responseAggregationType ?? null,
      observedAt: new Date().toISOString(),
      limitations: [
        'Search Analytics uses final data and is subject to Google data freshness and row limits.',
        'CTR and position are provider values, not A E calculations.',
      ],
    };
  }

  async function inspectUrl(token: string, input: { siteUrl: string; inspectionUrl: string }) {
    const response = await requestDigitalJson<InspectionResponse>(
      transport,
      {
        method: 'POST',
        url: INSPECTION,
        headers: { authorization: `Bearer ${token}` },
        body: JSON.stringify(input),
      },
      'google-search-console',
    );
    const result = response.inspectionResult?.indexStatusResult;
    return {
      siteUrl: input.siteUrl,
      inspectionUrl: input.inspectionUrl,
      verdict: result?.verdict ?? null,
      coverageState: result?.coverageState ?? null,
      indexingState: result?.indexingState ?? null,
      robotsTxtState: result?.robotsTxtState ?? null,
      pageFetchState: result?.pageFetchState ?? null,
      lastCrawlTime: result?.lastCrawlTime ?? null,
      googleCanonical: result?.googleCanonical ?? null,
      userCanonical: result?.userCanonical ?? null,
      observedAt: new Date().toISOString(),
      limitations: [
        'URL Inspection describes one URL at one observation time.',
        'It does not prove the indexing state of an entire website.',
      ],
    };
  }

  async function sitemaps(token: string, siteUrl: string) {
    const response = await requestDigitalJson<SitemapsResponse>(
      transport,
      {
        method: 'GET',
        url: `${WEBMASTERS}/sites/${encodeURIComponent(siteUrl)}/sitemaps`,
        headers: { authorization: `Bearer ${token}` },
      },
      'google-search-console',
    );
    return (response.sitemap ?? []).map(sitemap);
  }

  async function submitSitemap(token: string, input: { siteUrl: string; feedpath: string }) {
    await requestDigitalJson<unknown>(
      transport,
      {
        method: 'PUT',
        url: `${WEBMASTERS}/sites/${encodeURIComponent(input.siteUrl)}/sitemaps/${encodeURIComponent(input.feedpath)}`,
        headers: { authorization: `Bearer ${token}` },
      },
      'google-search-console',
      { allowEmpty: true },
    );
    const items = await sitemaps(token, input.siteUrl);
    const found = items.find((entry) => entry.path === input.feedpath);
    if (!found) {
      throw new Error(
        'Google accepted the sitemap submission but did not return it in the read-back.',
      );
    }
    return found;
  }

  async function deleteSitemap(token: string, input: { siteUrl: string; feedpath: string }) {
    await requestDigitalJson<unknown>(
      transport,
      {
        method: 'DELETE',
        url: `${WEBMASTERS}/sites/${encodeURIComponent(input.siteUrl)}/sitemaps/${encodeURIComponent(input.feedpath)}`,
        headers: { authorization: `Bearer ${token}` },
      },
      'google-search-console',
      { allowEmpty: true },
    );
  }

  return { properties, performance, inspectUrl, sitemaps, submitSitemap, deleteSitemap };
}
