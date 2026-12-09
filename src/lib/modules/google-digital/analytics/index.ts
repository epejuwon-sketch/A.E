import { requestDigitalJson, type DigitalTransport } from '../http';
import type { AnalyticsPropertySummary, AnalyticsReport } from '../types';

const ADMIN = 'https://analyticsadmin.googleapis.com/v1beta';
const DATA = 'https://analyticsdata.googleapis.com/v1beta';

interface AccountSummariesResponse {
  accountSummaries?: {
    account?: string;
    displayName?: string;
    propertySummaries?: {
      property?: string;
      displayName?: string;
      propertyType?: string;
      parent?: string;
    }[];
  }[];
  nextPageToken?: string;
}

interface PropertyResource {
  name?: string;
  displayName?: string;
  currencyCode?: string;
  timeZone?: string;
  propertyType?: string;
}

interface ReportResponse {
  dimensionHeaders?: { name?: string }[];
  metricHeaders?: { name?: string }[];
  rows?: { dimensionValues?: { value?: string }[]; metricValues?: { value?: string }[] }[];
  rowCount?: number;
  metadata?: { currencyCode?: string; timeZone?: string };
  samplingMetadatas?: { samplesReadCount?: string; samplingSpaceSize?: string }[];
  kind?: string;
}

function propertyIdFromName(name: string | undefined): string {
  return name?.split('/').at(-1) ?? '';
}

export interface AnalyticsAdapter {
  accountSummaries(
    token: string,
    input?: { pageToken?: string; pageSize?: number },
  ): Promise<{ items: AnalyticsPropertySummary[]; nextPageToken: string | null }>;
  property(token: string, propertyId: string): Promise<AnalyticsPropertySummary>;
  metadata(token: string, propertyId: string): Promise<Record<string, unknown>>;
  runReport(
    token: string,
    input: {
      propertyId: string;
      startDate: string;
      endDate: string;
      dimensions: string[];
      metrics: string[];
      limit: number;
      offset?: number;
      orderByMetric?: string;
    },
  ): Promise<AnalyticsReport>;
  runRealtime(
    token: string,
    input: { propertyId: string; dimensions: string[]; metrics: string[]; limit: number },
  ): Promise<AnalyticsReport>;
}

export function createAnalyticsAdapter(transport: DigitalTransport): AnalyticsAdapter {
  async function accountSummaries(
    token: string,
    input: { pageToken?: string; pageSize?: number } = {},
  ) {
    const params = new URLSearchParams({
      pageSize: String(Math.min(200, Math.max(1, input.pageSize ?? 100))),
    });
    if (input.pageToken) params.set('pageToken', input.pageToken);
    const response = await requestDigitalJson<AccountSummariesResponse>(
      transport,
      {
        method: 'GET',
        url: `${ADMIN}/accountSummaries?${params.toString()}`,
        headers: { authorization: `Bearer ${token}` },
      },
      'google-analytics',
    );
    const items = (response.accountSummaries ?? []).flatMap((account) =>
      (account.propertySummaries ?? []).map((property) => ({
        propertyId: propertyIdFromName(property.property),
        displayName: property.displayName ?? '',
        accountId: propertyIdFromName(account.account),
        accountName: account.displayName ?? '',
        currencyCode: null,
        timeZone: null,
        propertyType: property.propertyType ?? null,
        observedAt: new Date().toISOString(),
      })),
    );
    return { items, nextPageToken: response.nextPageToken ?? null };
  }

  async function property(token: string, propertyId: string) {
    const response = await requestDigitalJson<PropertyResource>(
      transport,
      {
        method: 'GET',
        url: `${ADMIN}/properties/${encodeURIComponent(propertyId)}`,
        headers: { authorization: `Bearer ${token}` },
      },
      'google-analytics',
    );
    return {
      propertyId: propertyIdFromName(response.name) || propertyId,
      displayName: response.displayName ?? '',
      accountId: '',
      accountName: '',
      currencyCode: response.currencyCode ?? null,
      timeZone: response.timeZone ?? null,
      propertyType: response.propertyType ?? null,
      observedAt: new Date().toISOString(),
    };
  }

  async function metadata(token: string, propertyId: string) {
    return requestDigitalJson<Record<string, unknown>>(
      transport,
      {
        method: 'GET',
        url: `${DATA}/properties/${encodeURIComponent(propertyId)}/metadata`,
        headers: { authorization: `Bearer ${token}` },
      },
      'google-analytics',
    );
  }

  function report(
    propertyId: string,
    startDate: string,
    endDate: string,
    dimensions: string[],
    metrics: string[],
    response: ReportResponse,
  ): AnalyticsReport {
    const dimensionNames = (response.dimensionHeaders ?? []).map((header) => header.name ?? '');
    const metricNames = (response.metricHeaders ?? []).map((header) => header.name ?? '');
    return {
      propertyId,
      startDate,
      endDate,
      dimensions: dimensionNames,
      metrics: metricNames,
      rows: (response.rows ?? []).map((row) => {
        const mapped: Record<string, string | number | null> = {};
        dimensionNames.forEach((name, index) => {
          mapped[name] = row.dimensionValues?.[index]?.value ?? null;
        });
        metricNames.forEach((name, index) => {
          const value = row.metricValues?.[index]?.value ?? null;
          const parsed = value === null ? null : Number(value);
          mapped[name] = parsed !== null && Number.isFinite(parsed) ? parsed : value;
        });
        return mapped;
      }),
      rowCount: response.rowCount ?? null,
      currencyCode: response.metadata?.currencyCode ?? null,
      timeZone: response.metadata?.timeZone ?? null,
      dataFreshness: null,
      sampling:
        response.samplingMetadatas?.length === 0
          ? 'Google returned sampling metadata with no sampled rows.'
          : response.samplingMetadatas
            ? `${response.samplingMetadatas.length} sampling metadata row(s) returned.`
            : null,
      observedAt: new Date().toISOString(),
      limitations: [
        'GA4 metrics and dimensions use Google definitions; zero or missing rows do not prove zero activity.',
        'The Data API does not provide a single site-wide data-freshness timestamp in this response.',
        ...(dimensions.length === 0 && metrics.length === 0 ? [] : []),
      ],
    };
  }

  async function runReport(
    token: string,
    input: {
      propertyId: string;
      startDate: string;
      endDate: string;
      dimensions: string[];
      metrics: string[];
      limit: number;
      offset?: number;
      orderByMetric?: string;
    },
  ) {
    const body = {
      dateRanges: [{ startDate: input.startDate, endDate: input.endDate }],
      dimensions: input.dimensions.map((name) => ({ name })),
      metrics: input.metrics.map((name) => ({ name })),
      limit: Math.min(1_000, Math.max(1, input.limit)),
      ...(input.offset ? { offset: Math.max(0, input.offset) } : {}),
      ...(input.orderByMetric
        ? { orderBys: [{ metric: { metricName: input.orderByMetric }, desc: true }] }
        : {}),
    };
    const response = await requestDigitalJson<ReportResponse>(
      transport,
      {
        method: 'POST',
        url: `${DATA}/properties/${encodeURIComponent(input.propertyId)}:runReport`,
        headers: { authorization: `Bearer ${token}` },
        body: JSON.stringify(body),
      },
      'google-analytics',
    );
    return report(
      input.propertyId,
      input.startDate,
      input.endDate,
      input.dimensions,
      input.metrics,
      response,
    );
  }

  async function runRealtime(
    token: string,
    input: { propertyId: string; dimensions: string[]; metrics: string[]; limit: number },
  ) {
    const body = {
      dimensions: input.dimensions.map((name) => ({ name })),
      metrics: input.metrics.map((name) => ({ name })),
      limit: Math.min(1_000, Math.max(1, input.limit)),
    };
    const response = await requestDigitalJson<ReportResponse>(
      transport,
      {
        method: 'POST',
        url: `${DATA}/properties/${encodeURIComponent(input.propertyId)}:runRealtimeReport`,
        headers: { authorization: `Bearer ${token}` },
        body: JSON.stringify(body),
      },
      'google-analytics',
    );
    return report(
      input.propertyId,
      'realtime',
      'realtime',
      input.dimensions,
      input.metrics,
      response,
    );
  }

  return { accountSummaries, property, metadata, runReport, runRealtime };
}
