import {
  requestGoogleJson,
  type WorkspaceTransport,
} from '@/lib/modules/google-workspace/transport';

import type {
  CloudAlertPolicy,
  CloudMetricDescriptor,
  CloudMetricPoint,
  CloudMetricSeries,
  CloudUptimeCheck,
} from '../types';

const MONITORING = 'https://monitoring.googleapis.com/v3';

interface ApiPoint {
  interval?: { endTime?: string };
  value?: {
    doubleValue?: number;
    int64Value?: string;
    distributionValue?: { mean?: number };
  };
}

interface ApiSeries {
  metric?: { type?: string; labels?: Record<string, string> };
  resource?: { type?: string; labels?: Record<string, string> };
  points?: ApiPoint[];
}

function pointValue(point: ApiPoint): { value: number | null; type: string } {
  const value = point.value;
  if (!value) return { value: null, type: 'unknown' };
  if (typeof value.doubleValue === 'number') return { value: value.doubleValue, type: 'double' };
  if (typeof value.int64Value === 'string') {
    const parsed = Number(value.int64Value);
    return { value: Number.isFinite(parsed) ? parsed : null, type: 'int64' };
  }
  if (typeof value.distributionValue?.mean === 'number') {
    return { value: value.distributionValue.mean, type: 'distribution_mean' };
  }
  return { value: null, type: 'unsupported' };
}

function mapPoints(points: ApiPoint[] | undefined): CloudMetricPoint[] {
  return (points ?? []).map((point) => {
    const value = pointValue(point);
    return {
      timestamp: point.interval?.endTime ?? '',
      value: value.value,
      valueType: value.type,
    };
  });
}

export interface MonitoringAdapter {
  querySeries(
    token: string,
    input: {
      projectId: string;
      filter: string;
      startTime: string;
      endTime: string;
      pageSize?: number;
      alignmentPeriodSeconds?: number;
    },
  ): Promise<CloudMetricSeries[]>;
  listAlertPolicies(token: string, projectId: string): Promise<CloudAlertPolicy[]>;
  listUptimeChecks(token: string, projectId: string): Promise<CloudUptimeCheck[]>;
  listMetricDescriptors(
    token: string,
    input: { projectId: string; filter?: string },
  ): Promise<CloudMetricDescriptor[]>;
}

export function createMonitoringAdapter(transport: WorkspaceTransport): MonitoringAdapter {
  const root = (projectId: string) => `${MONITORING}/projects/${encodeURIComponent(projectId)}`;

  return {
    async querySeries(token, input) {
      const params = new URLSearchParams({
        filter: input.filter,
        'interval.startTime': input.startTime,
        'interval.endTime': input.endTime,
        pageSize: String(Math.min(input.pageSize ?? 25, 100)),
      });
      if (input.alignmentPeriodSeconds) {
        params.set('aggregation.alignmentPeriod', `${input.alignmentPeriodSeconds}s`);
        params.set('aggregation.perSeriesAligner', 'ALIGN_MEAN');
      }
      const result = await requestGoogleJson<{ timeSeries?: ApiSeries[] }>(
        transport,
        {
          method: 'GET',
          url: `${root(input.projectId)}/timeSeries?${params.toString()}`,
          accessToken: token,
        },
        'google-cloud-monitoring',
      );
      return (result.timeSeries ?? []).map((series) => ({
        metricType: series.metric?.type ?? 'unknown',
        resourceType: series.resource?.type ?? 'unknown',
        labels: { ...(series.resource?.labels ?? {}), ...(series.metric?.labels ?? {}) },
        points: mapPoints(series.points),
      }));
    },

    async listAlertPolicies(token, projectId) {
      const result = await requestGoogleJson<{
        alertPolicies?: {
          name?: string;
          displayName?: string;
          enabled?: boolean;
          severity?: string;
          conditions?: unknown[];
        }[];
      }>(
        transport,
        {
          method: 'GET',
          url: `${root(projectId)}/alertPolicies?pageSize=100`,
          accessToken: token,
        },
        'google-cloud-monitoring',
      );
      return (result.alertPolicies ?? []).map((policy) => ({
        name: policy.name ?? 'unknown',
        displayName: policy.displayName ?? policy.name ?? 'Unnamed alert policy',
        enabled: policy.enabled === true,
        severity: policy.severity ?? null,
        conditions: policy.conditions?.length ?? 0,
        sourceApi: 'Cloud Monitoring API v3',
      }));
    },

    async listUptimeChecks(token, projectId) {
      const result = await requestGoogleJson<{
        uptimeCheckConfigs?: {
          name?: string;
          displayName?: string;
          monitoredResource?: { type?: string };
          period?: string;
          timeout?: string;
        }[];
      }>(
        transport,
        {
          method: 'GET',
          url: `${root(projectId)}/uptimeCheckConfigs?pageSize=100`,
          accessToken: token,
        },
        'google-cloud-monitoring',
      );
      return (result.uptimeCheckConfigs ?? []).map((check) => ({
        name: check.name ?? 'unknown',
        displayName: check.displayName ?? check.name ?? 'Unnamed uptime check',
        monitoredResourceType: check.monitoredResource?.type ?? null,
        period: check.period ?? null,
        timeout: check.timeout ?? null,
        sourceApi: 'Cloud Monitoring API v3',
      }));
    },

    async listMetricDescriptors(token, input) {
      const params = new URLSearchParams({ pageSize: '100' });
      if (input.filter) params.set('filter', input.filter);
      const result = await requestGoogleJson<{
        metricDescriptors?: {
          type?: string;
          displayName?: string;
          metricKind?: string;
          valueType?: string;
          unit?: string;
          description?: string;
        }[];
      }>(
        transport,
        {
          method: 'GET',
          url: `${root(input.projectId)}/metricDescriptors?${params.toString()}`,
          accessToken: token,
        },
        'google-cloud-monitoring',
      );
      return (result.metricDescriptors ?? []).map((descriptor) => ({
        type: descriptor.type ?? 'unknown',
        displayName: descriptor.displayName ?? descriptor.type ?? 'Unknown metric',
        metricKind: descriptor.metricKind ?? 'UNKNOWN',
        valueType: descriptor.valueType ?? 'UNKNOWN',
        unit: descriptor.unit ?? null,
        description: descriptor.description ?? null,
      }));
    },
  };
}
