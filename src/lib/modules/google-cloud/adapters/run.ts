import {
  googleJsonBody,
  requestGoogleJson,
  type WorkspaceTransport,
} from '@/lib/modules/google-workspace/transport';

import type { CloudPage, CloudRunCondition, CloudRunRevision, CloudRunService } from '../types';

const RUN = 'https://run.googleapis.com/v2';

interface ApiCondition {
  type?: string;
  state?: string;
  status?: string;
  reason?: string;
  message?: string;
}

interface ApiTraffic {
  revision?: string;
  percent?: number;
  tag?: string;
  latestRevision?: boolean;
}

interface ApiService {
  name?: string;
  uid?: string;
  uri?: string;
  latestReadyRevision?: string;
  latestCreatedRevision?: string;
  ingress?: string;
  launchStage?: string;
  createTime?: string;
  updateTime?: string;
  conditions?: ApiCondition[];
  traffic?: ApiTraffic[];
  template?: {
    containers?: {
      image?: string;
      resources?: { limits?: Record<string, string> };
      env?: { name?: string; value?: string; valueSource?: unknown }[];
    }[];
  };
}

interface ApiRevision {
  name?: string;
  service?: string;
  createTime?: string;
  conditions?: ApiCondition[];
  containers?: { image?: string }[];
}

function basename(value: string | undefined): string | null {
  if (!value) return null;
  const parts = value.split('/').filter(Boolean);
  return parts.at(-1) ?? null;
}

function conditions(value: ApiCondition[] | undefined): CloudRunCondition[] {
  return (value ?? []).map((condition) => ({
    type: condition.type ?? 'unknown',
    status: condition.state ?? condition.status ?? 'unknown',
    reason: condition.reason ?? null,
    message: condition.message ?? null,
  }));
}

function mapService(
  projectId: string,
  region: string,
  service: ApiService,
  observedAt: string,
): CloudRunService {
  return {
    projectId,
    region,
    name: basename(service.name) ?? 'unknown',
    url: service.uri ?? null,
    latestReadyRevision: basename(service.latestReadyRevision),
    latestCreatedRevision: basename(service.latestCreatedRevision),
    ingress: service.ingress ?? null,
    launchStage: service.launchStage ?? null,
    createTime: service.createTime ?? null,
    updateTime: service.updateTime ?? null,
    conditions: conditions(service.conditions),
    traffic: (service.traffic ?? []).map((entry) => ({
      revision: basename(entry.revision),
      percent: typeof entry.percent === 'number' ? entry.percent : null,
      tag: entry.tag ?? null,
      latestRevision: entry.latestRevision === true,
    })),
    sourceApi: 'Cloud Run Admin API v2',
    observedAt,
  };
}

function mapRevision(revision: ApiRevision, observedAt: string): CloudRunRevision {
  return {
    name: basename(revision.name) ?? 'unknown',
    service: basename(revision.service),
    createTime: revision.createTime ?? null,
    conditions: conditions(revision.conditions),
    image: revision.containers?.[0]?.image ?? null,
    sourceApi: 'Cloud Run Admin API v2',
    observedAt,
  };
}

export interface RunDeployInput {
  projectId: string;
  region: string;
  serviceName: string;
  image: string;
  environment?: { name: string; secret: string; version?: string }[];
  cpu?: string;
  memory?: string;
  minInstances?: number;
  maxInstances?: number;
  concurrency?: number;
  timeoutSeconds?: number;
}

export interface RunAdapter {
  listServices(
    token: string,
    input: { projectId: string; region: string; pageSize?: number; pageToken?: string },
  ): Promise<CloudPage<CloudRunService>>;
  getService(
    token: string,
    input: { projectId: string; region: string; serviceName: string },
  ): Promise<CloudRunService>;
  listRevisions(
    token: string,
    input: {
      projectId: string;
      region: string;
      serviceName?: string;
      pageSize?: number;
      pageToken?: string;
    },
  ): Promise<CloudPage<CloudRunRevision>>;
  deploy(token: string, input: RunDeployInput): Promise<CloudRunService>;
  rollback(
    token: string,
    input: { projectId: string; region: string; serviceName: string; revision: string },
  ): Promise<CloudRunService>;
}

export function createRunAdapter(transport: WorkspaceTransport, now: () => string): RunAdapter {
  const base = (projectId: string, region: string) =>
    `${RUN}/projects/${encodeURIComponent(projectId)}/locations/${encodeURIComponent(region)}`;

  async function get(
    token: string,
    projectId: string,
    region: string,
    serviceName: string,
  ): Promise<CloudRunService> {
    const result = await requestGoogleJson<ApiService>(
      transport,
      {
        method: 'GET',
        url: `${base(projectId, region)}/services/${encodeURIComponent(serviceName)}`,
        accessToken: token,
      },
      'google-cloud-run',
    );
    return mapService(projectId, region, result, now());
  }

  return {
    async listServices(token, input) {
      const params = new URLSearchParams({
        pageSize: String(Math.min(input.pageSize ?? 25, 100)),
      });
      if (input.pageToken) params.set('pageToken', input.pageToken);
      const result = await requestGoogleJson<{
        services?: ApiService[];
        nextPageToken?: string;
      }>(
        transport,
        {
          method: 'GET',
          url: `${base(input.projectId, input.region)}/services?${params.toString()}`,
          accessToken: token,
        },
        'google-cloud-run',
      );
      const observedAt = now();
      return {
        items: (result.services ?? []).map((service) =>
          mapService(input.projectId, input.region, service, observedAt),
        ),
        nextPageToken: result.nextPageToken ?? null,
        sourceApi: 'Cloud Run Admin API v2',
        observedAt,
        truncated: Boolean(result.nextPageToken),
      };
    },

    getService(token, input) {
      return get(token, input.projectId, input.region, input.serviceName);
    },

    async listRevisions(token, input) {
      const params = new URLSearchParams({
        pageSize: String(Math.min(input.pageSize ?? 25, 100)),
      });
      if (input.pageToken) params.set('pageToken', input.pageToken);
      if (input.serviceName) {
        params.set('filter', `service="${input.serviceName}"`);
      }
      const result = await requestGoogleJson<{
        revisions?: ApiRevision[];
        nextPageToken?: string;
      }>(
        transport,
        {
          method: 'GET',
          url: `${base(input.projectId, input.region)}/revisions?${params.toString()}`,
          accessToken: token,
        },
        'google-cloud-run',
      );
      const observedAt = now();
      return {
        items: (result.revisions ?? []).map((revision) => mapRevision(revision, observedAt)),
        nextPageToken: result.nextPageToken ?? null,
        sourceApi: 'Cloud Run Admin API v2',
        observedAt,
        truncated: Boolean(result.nextPageToken),
      };
    },

    async deploy(token, input) {
      const container: Record<string, unknown> = {
        image: input.image,
        ...(input.cpu || input.memory
          ? {
              resources: {
                limits: {
                  ...(input.cpu ? { cpu: input.cpu } : {}),
                  ...(input.memory ? { memory: input.memory } : {}),
                },
              },
            }
          : {}),
        ...(input.environment?.length
          ? {
              env: input.environment.map((entry) => ({
                name: entry.name,
                valueSource: {
                  secretKeyRef: {
                    secret: entry.secret,
                    ...(entry.version ? { version: entry.version } : {}),
                  },
                },
              })),
            }
          : {}),
      };
      const template: Record<string, unknown> = {
        containers: [container],
        ...(input.minInstances !== undefined || input.maxInstances !== undefined
          ? {
              scaling: {
                ...(input.minInstances !== undefined
                  ? { minInstanceCount: input.minInstances }
                  : {}),
                ...(input.maxInstances !== undefined
                  ? { maxInstanceCount: input.maxInstances }
                  : {}),
              },
            }
          : {}),
        ...(input.concurrency !== undefined
          ? { maxInstanceRequestConcurrency: input.concurrency }
          : {}),
        ...(input.timeoutSeconds !== undefined ? { timeout: `${input.timeoutSeconds}s` } : {}),
      };

      let existing: CloudRunService | null = null;
      try {
        existing = await get(token, input.projectId, input.region, input.serviceName);
      } catch (error) {
        if (!(error instanceof Error) || !('code' in error) || error.code !== 'not_found')
          throw error;
      }

      if (existing) {
        const result = await requestGoogleJson<ApiService>(
          transport,
          {
            method: 'PATCH',
            url: `${base(input.projectId, input.region)}/services/${encodeURIComponent(input.serviceName)}?updateMask=template`,
            accessToken: token,
            ...googleJsonBody({ template }),
          },
          'google-cloud-run',
        );
        return mapService(input.projectId, input.region, result, now());
      }

      const result = await requestGoogleJson<ApiService>(
        transport,
        {
          method: 'POST',
          url: `${base(input.projectId, input.region)}/services?serviceId=${encodeURIComponent(input.serviceName)}`,
          accessToken: token,
          ...googleJsonBody({ template }),
        },
        'google-cloud-run',
      );
      return mapService(input.projectId, input.region, result, now());
    },

    async rollback(token, input) {
      const result = await requestGoogleJson<ApiService>(
        transport,
        {
          method: 'PATCH',
          url: `${base(input.projectId, input.region)}/services/${encodeURIComponent(input.serviceName)}?updateMask=traffic`,
          accessToken: token,
          ...googleJsonBody({ traffic: [{ revision: input.revision, percent: 100 }] }),
        },
        'google-cloud-run',
      );
      return mapService(input.projectId, input.region, result, now());
    },
  };
}
