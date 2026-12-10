import {
  googleJsonBody,
  requestGoogleJson,
  type WorkspaceTransport,
} from '@/lib/modules/google-workspace/transport';

import type { CloudBuild, CloudBuildStep, CloudPage } from '../types';

const BUILDS = 'https://cloudbuild.googleapis.com/v1';

interface ApiBuild {
  id?: string;
  projectId?: string;
  status?: string;
  statusDetail?: string;
  createTime?: string;
  startTime?: string;
  finishTime?: string;
  logUrl?: string;
  images?: string[];
  steps?: {
    name?: string;
    status?: string;
    exitCode?: number;
    timing?: Record<string, string>;
  }[];
  substitutions?: Record<string, string>;
  failureInfo?: { detail?: string };
  source?: {
    storageSource?: { bucket?: string; object?: string; generation?: string };
    repoSource?: { repoName?: string; branchName?: string; tagName?: string; commitSha?: string };
  };
}

function sourceLabel(source: ApiBuild['source']): string | null {
  if (source?.storageSource) {
    return `gs://${source.storageSource.bucket ?? 'unknown'}/${source.storageSource.object ?? 'unknown'}`;
  }
  if (source?.repoSource) {
    const repo = source.repoSource;
    return `${repo.repoName ?? 'repository'}@${repo.branchName ?? repo.tagName ?? repo.commitSha ?? 'unknown'}`;
  }
  return null;
}

function mapBuild(build: ApiBuild, observedAt: string): CloudBuild {
  return {
    id: build.id ?? 'unknown',
    projectId: build.projectId ?? 'unknown',
    status: build.status ?? 'STATUS_UNKNOWN',
    statusDetail: build.statusDetail ?? null,
    createTime: build.createTime ?? null,
    startTime: build.startTime ?? null,
    finishTime: build.finishTime ?? null,
    logUrl: build.logUrl ?? null,
    source: sourceLabel(build.source),
    images: build.images ?? [],
    steps: (build.steps ?? []).map((step): CloudBuildStep => ({
      name: step.name ?? 'unknown',
      status: step.status ?? null,
      exitCode: typeof step.exitCode === 'number' ? step.exitCode : null,
      timing: step.timing ?? null,
    })),
    substitutions: Object.keys(build.substitutions ?? {}).map((key) => ({
      key,
      value: '[redacted]',
    })),
    failureInfo: build.failureInfo?.detail ?? null,
    sourceApi: 'Cloud Build API v1',
    observedAt,
  };
}

export interface BuildCreateInput {
  projectId: string;
  source:
    | { storage: { bucket: string; object: string; generation?: string } }
    | { repo: { repoName: string; branchName?: string; tagName?: string; commitSha?: string } };
  steps: { name: string; args?: string[] }[];
  images?: string[];
  substitutions?: Record<string, string>;
  timeoutSeconds?: number;
}

export interface BuildsAdapter {
  listBuilds(
    token: string,
    input: { projectId: string; pageSize?: number; pageToken?: string },
  ): Promise<CloudPage<CloudBuild>>;
  getBuild(token: string, projectId: string, buildId: string): Promise<CloudBuild>;
  createBuild(token: string, input: BuildCreateInput): Promise<CloudBuild>;
}

export function createBuildsAdapter(
  transport: WorkspaceTransport,
  now: () => string,
): BuildsAdapter {
  return {
    async listBuilds(token, input) {
      const params = new URLSearchParams({
        pageSize: String(Math.min(input.pageSize ?? 25, 100)),
      });
      if (input.pageToken) params.set('pageToken', input.pageToken);
      const result = await requestGoogleJson<{
        builds?: ApiBuild[];
        nextPageToken?: string;
      }>(
        transport,
        {
          method: 'GET',
          url: `${BUILDS}/projects/${encodeURIComponent(input.projectId)}/builds?${params.toString()}`,
          accessToken: token,
        },
        'google-cloud-build',
      );
      const observedAt = now();
      return {
        items: (result.builds ?? []).map((build) => mapBuild(build, observedAt)),
        nextPageToken: result.nextPageToken ?? null,
        sourceApi: 'Cloud Build API v1',
        observedAt,
        truncated: Boolean(result.nextPageToken),
      };
    },

    async getBuild(token, projectId, buildId) {
      const result = await requestGoogleJson<ApiBuild>(
        transport,
        {
          method: 'GET',
          url: `${BUILDS}/projects/${encodeURIComponent(projectId)}/builds/${encodeURIComponent(buildId)}`,
          accessToken: token,
        },
        'google-cloud-build',
      );
      return mapBuild(result, now());
    },

    async createBuild(token, input) {
      const result = await requestGoogleJson<ApiBuild>(
        transport,
        {
          method: 'POST',
          url: `${BUILDS}/projects/${encodeURIComponent(input.projectId)}/builds`,
          accessToken: token,
          ...googleJsonBody({
            source:
              'storage' in input.source
                ? {
                    storageSource: {
                      bucket: input.source.storage.bucket,
                      object: input.source.storage.object,
                      ...(input.source.storage.generation
                        ? { generation: input.source.storage.generation }
                        : {}),
                    },
                  }
                : { repoSource: input.source.repo },
            steps: input.steps.map((step) => ({
              name: step.name,
              ...(step.args?.length ? { args: step.args } : {}),
            })),
            ...(input.images?.length ? { images: input.images } : {}),
            ...(input.substitutions ? { substitutions: input.substitutions } : {}),
            ...(input.timeoutSeconds ? { timeout: `${input.timeoutSeconds}s` } : {}),
          }),
        },
        'google-cloud-build',
      );
      return mapBuild(result, now());
    },
  };
}
