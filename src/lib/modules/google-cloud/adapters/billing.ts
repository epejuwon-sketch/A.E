import {
  requestGoogleJson,
  type WorkspaceTransport,
} from '@/lib/modules/google-workspace/transport';

import type { CloudBillingAccount, CloudBillingAssociation, CloudBillingSummary } from '../types';

const BILLING = 'https://cloudbilling.googleapis.com/v1';

export interface BillingAdapter {
  billingInfo(token: string, projectId: string): Promise<CloudBillingAssociation>;
  summary(token: string, projectId: string): Promise<CloudBillingSummary>;
}

export function createBillingAdapter(
  transport: WorkspaceTransport,
  now: () => string,
): BillingAdapter {
  return {
    async billingInfo(token, projectId) {
      const result = await requestGoogleJson<{
        name?: string;
        billingAccountName?: string;
        billingEnabled?: boolean;
      }>(
        transport,
        {
          method: 'GET',
          url: `${BILLING}/projects/${encodeURIComponent(projectId)}/billingInfo`,
          accessToken: token,
        },
        'google-cloud-billing',
      );
      return {
        billingAccountName: result.billingAccountName ?? null,
        billingEnabled: result.billingEnabled === true,
        sourceApi: 'Cloud Billing API v1',
      };
    },

    async summary(token, projectId) {
      const unavailable: string[] = [];
      const sources: string[] = [];
      let billingAssociation: CloudBillingAssociation | null = null;
      try {
        billingAssociation = await this.billingInfo(token, projectId);
        sources.push('Cloud Billing API v1 project billingInfo');
      } catch {
        unavailable.push('Project billing association');
      }

      let accounts: CloudBillingAccount[] = [];
      try {
        const result = await requestGoogleJson<{
          billingAccounts?: {
            name?: string;
            displayName?: string;
            open?: boolean;
            currencyCode?: string;
          }[];
        }>(
          transport,
          {
            method: 'GET',
            url: `${BILLING}/billingAccounts?pageSize=100`,
            accessToken: token,
          },
          'google-cloud-billing',
        );
        accounts = (result.billingAccounts ?? []).map((account) => ({
          name: account.name ?? 'unknown',
          displayName: account.displayName ?? account.name ?? 'Unnamed billing account',
          open: account.open === true,
          currencyCode: account.currencyCode ?? null,
        }));
        sources.push('Cloud Billing API v1 billingAccounts');
      } catch {
        unavailable.push('Accessible billing accounts');
      }

      return {
        projectId,
        billingAssociation,
        accounts,
        costSummary: {
          available: false,
          reason:
            'The Cloud Billing API does not expose projected or itemised cost summaries for this integration. A BigQuery billing export is not configured.',
        },
        sources,
        unavailable,
        observedAt: now(),
      };
    },
  };
}
