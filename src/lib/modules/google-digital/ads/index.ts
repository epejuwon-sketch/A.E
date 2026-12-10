import { WorkspaceError } from '@/lib/modules/google-workspace/errors';

import { requestDigitalJson, type DigitalTransport } from '../http';
import type { AdsCampaign, AdsCustomer, AdsPerformanceReport } from '../types';

interface AdsResource {
  customer?: {
    id?: string;
    descriptiveName?: string;
    currencyCode?: string;
    timeZone?: string;
    status?: string;
    manager?: boolean;
  };
  campaign?: { resourceName?: string; id?: string; name?: string; status?: string };
  campaignBudget?: { resourceName?: string; amountMicros?: string };
  metrics?: {
    impressions?: string;
    clicks?: string;
    costMicros?: string;
    conversions?: number;
    conversionsValue?: number;
  };
}

interface SearchResponse {
  results?: AdsResource[];
  nextPageToken?: string;
}

interface MutateResponse {
  results?: { resourceName?: string }[];
}

interface AccessibleCustomersResponse {
  resourceNames?: string[];
}

interface AdsCredentials {
  token: string;
  developerToken: string | null;
  loginCustomerId: string | null;
  version: string;
}

function idFromResource(value: string | undefined): string {
  return value?.split('/').at(-1) ?? '';
}

function num(value: string | number | undefined): number | null {
  if (value === undefined) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export interface AdsAdapter {
  accessibleCustomers(credentials: AdsCredentials): Promise<string[]>;
  customer(credentials: AdsCredentials, customerId: string): Promise<AdsCustomer>;
  search(
    credentials: AdsCredentials,
    customerId: string,
    query: string,
    input?: { pageToken?: string; pageSize?: number },
  ): Promise<SearchResponse>;
  campaigns(
    credentials: AdsCredentials,
    customerId: string,
    input: { startDate: string; endDate: string },
  ): Promise<AdsPerformanceReport>;
  updateCampaign(
    credentials: AdsCredentials,
    input: { customerId: string; campaignId: string; status?: 'ENABLED' | 'PAUSED'; name?: string },
  ): Promise<string>;
  updateBudget(
    credentials: AdsCredentials,
    input: { customerId: string; budgetResourceName: string; amountMicros: string },
  ): Promise<string>;
  updateKeyword(
    credentials: AdsCredentials,
    input: { customerId: string; keywordResourceName: string; status: 'ENABLED' | 'PAUSED' },
  ): Promise<string>;
  budget(
    credentials: AdsCredentials,
    customerId: string,
    budgetResourceName: string,
  ): Promise<{ resourceName: string; amountMicros: string | null } | null>;
  campaign(
    credentials: AdsCredentials,
    customerId: string,
    campaignId: string,
  ): Promise<AdsCampaign | null>;
  keyword(
    credentials: AdsCredentials,
    customerId: string,
    keywordResourceName: string,
  ): Promise<{ resourceName: string; status: string | null } | null>;
}

export function createAdsAdapter(transport: DigitalTransport): AdsAdapter {
  function base(version: string): string {
    return `https://googleads.googleapis.com/${version}`;
  }

  function headers(credentials: AdsCredentials): Record<string, string> {
    return {
      authorization: `Bearer ${credentials.token}`,
      ...(credentials.developerToken ? { 'developer-token': credentials.developerToken } : {}),
      ...(credentials.loginCustomerId ? { 'login-customer-id': credentials.loginCustomerId } : {}),
    };
  }

  async function accessibleCustomers(credentials: AdsCredentials) {
    const response = await requestDigitalJson<AccessibleCustomersResponse>(
      transport,
      {
        method: 'GET',
        url: `${base(credentials.version)}/customers:listAccessibleCustomers`,
        headers: headers(credentials),
      },
      'google-ads',
    );
    return (response.resourceNames ?? [])
      .map((name) => name.split('/').at(-1) ?? '')
      .filter(Boolean);
  }

  async function customer(credentials: AdsCredentials, customerId: string) {
    const response = await search(
      credentials,
      customerId,
      'SELECT customer.id, customer.descriptive_name, customer.currency_code, customer.time_zone, customer.status, customer.manager FROM customer LIMIT 1',
    );
    const customer = response.results?.[0]?.customer;
    return {
      customerId: customer?.id ?? customerId,
      descriptiveName: customer?.descriptiveName ?? null,
      currencyCode: customer?.currencyCode ?? null,
      timeZone: customer?.timeZone ?? null,
      status: customer?.status ?? null,
      manager: customer?.manager === true,
      observedAt: new Date().toISOString(),
    };
  }

  async function search(
    credentials: AdsCredentials,
    customerId: string,
    query: string,
    input: { pageToken?: string; pageSize?: number } = {},
  ) {
    return requestDigitalJson<SearchResponse>(
      transport,
      {
        method: 'POST',
        url: `${base(credentials.version)}/customers/${encodeURIComponent(customerId)}/googleAds:search`,
        headers: headers(credentials),
        body: JSON.stringify({
          query,
          pageSize: Math.min(1_000, Math.max(1, input.pageSize ?? 500)),
          ...(input.pageToken ? { pageToken: input.pageToken } : {}),
        }),
      },
      'google-ads',
    );
  }

  function mapCampaign(customerId: string, resource: AdsResource): AdsCampaign {
    return {
      customerId,
      campaignId: resource.campaign?.id ?? idFromResource(resource.campaign?.resourceName),
      name: resource.campaign?.name ?? '',
      status: resource.campaign?.status ?? 'UNKNOWN',
      budgetResourceName: resource.campaignBudget?.resourceName ?? null,
      budgetAmountMicros: resource.campaignBudget?.amountMicros ?? null,
      currencyCode: resource.customer?.currencyCode ?? null,
      timeZone: resource.customer?.timeZone ?? null,
      impressions: num(resource.metrics?.impressions),
      clicks: num(resource.metrics?.clicks),
      costMicros: resource.metrics?.costMicros ?? null,
      conversions: num(resource.metrics?.conversions),
      conversionValue: num(resource.metrics?.conversionsValue),
      observedAt: new Date().toISOString(),
    };
  }

  async function campaigns(
    credentials: AdsCredentials,
    customerId: string,
    input: { startDate: string; endDate: string },
  ) {
    const query = `SELECT customer.currency_code, customer.time_zone, campaign.id, campaign.name, campaign.status, campaign_budget.resource_name, campaign_budget.amount_micros, metrics.impressions, metrics.clicks, metrics.cost_micros, metrics.conversions, metrics.conversions_value FROM campaign WHERE segments.date BETWEEN '${input.startDate}' AND '${input.endDate}' ORDER BY campaign.id`;
    const resources: AdsResource[] = [];
    let pageToken: string | undefined;
    for (let page = 0; page < 10; page += 1) {
      const response = await search(credentials, customerId, query, {
        pageSize: 1_000,
        ...(pageToken ? { pageToken } : {}),
      });
      resources.push(...(response.results ?? []));
      pageToken = response.nextPageToken;
      if (!pageToken) break;
    }
    const items = resources.map((resource) => mapCampaign(customerId, resource));
    return {
      customerId,
      startDate: input.startDate,
      endDate: input.endDate,
      currencyCode: items[0]?.currencyCode ?? null,
      timeZone: items[0]?.timeZone ?? null,
      campaigns: items,
      totals: items.reduce(
        (total, campaign) => ({
          impressions: total.impressions + (campaign.impressions ?? 0),
          clicks: total.clicks + (campaign.clicks ?? 0),
          costMicros: String(BigInt(total.costMicros) + BigInt(campaign.costMicros ?? '0')),
          conversions: total.conversions + (campaign.conversions ?? 0),
          conversionValue: total.conversionValue + (campaign.conversionValue ?? 0),
        }),
        { impressions: 0, clicks: 0, costMicros: '0', conversions: 0, conversionValue: 0 },
      ),
      observedAt: new Date().toISOString(),
      limitations: [
        'Cost and budgets use Google micros and the customer currency.',
        'Ads conversions are not equivalent to GA4 sessions or key events.',
        'A zero row may mean no data, not zero spend.',
        ...(pageToken
          ? ['Only the first 10,000 campaign rows were read; the report is truncated.']
          : []),
      ],
    };
  }

  async function updateCampaign(
    credentials: AdsCredentials,
    input: { customerId: string; campaignId: string; status?: 'ENABLED' | 'PAUSED'; name?: string },
  ) {
    const update: Record<string, unknown> = {
      resourceName: `customers/${input.customerId}/campaigns/${input.campaignId}`,
    };
    const masks: string[] = [];
    if (input.status) {
      update.status = input.status;
      masks.push('status');
    }
    if (input.name) {
      update.name = input.name;
      masks.push('name');
    }
    if (masks.length === 0) throw new Error('No campaign change was requested.');
    const response = await requestDigitalJson<MutateResponse>(
      transport,
      {
        method: 'POST',
        url: `${base(credentials.version)}/customers/${encodeURIComponent(input.customerId)}/campaigns:mutate`,
        headers: headers(credentials),
        body: JSON.stringify({ operations: [{ update, updateMask: masks.join(',') }] }),
      },
      'google-ads',
    );
    return response.results?.[0]?.resourceName ?? (update.resourceName as string);
  }

  async function updateBudget(
    credentials: AdsCredentials,
    input: { customerId: string; budgetResourceName: string; amountMicros: string },
  ) {
    const response = await requestDigitalJson<MutateResponse>(
      transport,
      {
        method: 'POST',
        url: `${base(credentials.version)}/customers/${encodeURIComponent(input.customerId)}/campaignBudgets:mutate`,
        headers: headers(credentials),
        body: JSON.stringify({
          operations: [
            {
              update: {
                resourceName: input.budgetResourceName,
                amountMicros: input.amountMicros,
              },
              updateMask: 'amountMicros',
            },
          ],
        }),
      },
      'google-ads',
    );
    return response.results?.[0]?.resourceName ?? input.budgetResourceName;
  }

  async function updateKeyword(
    credentials: AdsCredentials,
    input: { customerId: string; keywordResourceName: string; status: 'ENABLED' | 'PAUSED' },
  ) {
    const response = await requestDigitalJson<MutateResponse>(
      transport,
      {
        method: 'POST',
        url: `${base(credentials.version)}/customers/${encodeURIComponent(input.customerId)}/adGroupCriteria:mutate`,
        headers: headers(credentials),
        body: JSON.stringify({
          operations: [
            {
              update: { resourceName: input.keywordResourceName, status: input.status },
              updateMask: 'status',
            },
          ],
        }),
      },
      'google-ads',
    );
    return response.results?.[0]?.resourceName ?? input.keywordResourceName;
  }

  async function budget(
    credentials: AdsCredentials,
    customerId: string,
    budgetResourceName: string,
  ) {
    if (!/^customers\/\d+\/campaignBudgets\/\d+$/.test(budgetResourceName)) {
      throw new WorkspaceError({
        code: 'validation_error',
        status: 422,
        message: 'budgetResourceName is invalid.',
        publicMessage: 'The campaign budget resource name is invalid.',
        serviceId: 'google-ads',
      });
    }
    const response = await search(
      credentials,
      customerId,
      `SELECT campaign_budget.resource_name, campaign_budget.amount_micros FROM campaign_budget WHERE campaign_budget.resource_name = '${budgetResourceName}' LIMIT 1`,
    );
    const value = response.results?.[0]?.campaignBudget;
    return value
      ? {
          resourceName: value.resourceName ?? budgetResourceName,
          amountMicros: value.amountMicros ?? null,
        }
      : null;
  }

  async function campaign(credentials: AdsCredentials, customerId: string, campaignId: string) {
    const response = await search(
      credentials,
      customerId,
      `SELECT campaign.id, campaign.name, campaign.status, campaign_budget.resource_name, campaign_budget.amount_micros, customer.currency_code, customer.time_zone FROM campaign WHERE campaign.id = ${campaignId} LIMIT 1`,
    );
    const resource = response.results?.[0];
    return resource ? mapCampaign(customerId, resource) : null;
  }

  async function keyword(
    credentials: AdsCredentials,
    customerId: string,
    keywordResourceName: string,
  ) {
    if (!/^customers\/\d+\/adGroupCriteria\/\d+$/.test(keywordResourceName)) {
      throw new WorkspaceError({
        code: 'validation_error',
        status: 422,
        message: 'keywordResourceName is invalid.',
        publicMessage: 'The keyword resource name is invalid.',
        serviceId: 'google-ads',
      });
    }
    const response = await search(
      credentials,
      customerId,
      `SELECT ad_group_criterion.resource_name, ad_group_criterion.status FROM ad_group_criterion WHERE ad_group_criterion.resource_name = '${keywordResourceName}' LIMIT 1`,
    );
    const value = response.results?.[0] as
      { adGroupCriterion?: { resourceName?: string; status?: string } } | undefined;
    return value?.adGroupCriterion
      ? {
          resourceName: value.adGroupCriterion.resourceName ?? keywordResourceName,
          status: value.adGroupCriterion.status ?? null,
        }
      : null;
  }

  return {
    accessibleCustomers,
    customer,
    search,
    campaigns,
    updateCampaign,
    updateBudget,
    updateKeyword,
    budget,
    campaign,
    keyword,
  };
}
