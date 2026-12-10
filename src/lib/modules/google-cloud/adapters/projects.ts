import {
  requestGoogleJson,
  type WorkspaceTransport,
} from '@/lib/modules/google-workspace/transport';

import type { CloudApiState, CloudPage, CloudProject } from '../types';

const RESOURCE_MANAGER = 'https://cloudresourcemanager.googleapis.com/v1';
const SERVICE_USAGE = 'https://serviceusage.googleapis.com/v1';

interface ApiProject {
  projectId?: string;
  projectNumber?: string;
  name?: string;
  lifecycleState?: string;
  projectLifecycleState?: string;
  labels?: Record<string, string>;
  createTime?: string;
  parent?: { type?: string; id?: string } | string;
}

function parentValue(parent: ApiProject['parent']): string | null {
  if (!parent) return null;
  if (typeof parent === 'string') return parent;
  return parent.id ? `${parent.type ?? 'unknown'}/${parent.id}` : null;
}

function mapProject(
  project: ApiProject,
  observedAt: string,
  allowlist: ReadonlySet<string>,
): CloudProject {
  const projectId = project.projectId ?? '';
  return {
    projectId,
    projectNumber: project.projectNumber ?? null,
    displayName: project.name ?? projectId,
    state: project.lifecycleState ?? project.projectLifecycleState ?? 'UNKNOWN',
    labels: project.labels ?? {},
    createTime: project.createTime ?? null,
    parent: parentValue(project.parent),
    allowedByPolicy: allowlist.size === 0 || allowlist.has(projectId),
    sourceApi: 'Cloud Resource Manager API v1',
    observedAt,
  };
}

export interface ProjectsAdapter {
  listProjects(
    token: string,
    input: { pageSize?: number; pageToken?: string; allowlist: ReadonlySet<string> },
  ): Promise<{ items: CloudProject[]; nextPageToken: string | null; observedAt: string }>;
  getProject(
    token: string,
    projectId: string,
    allowlist: ReadonlySet<string>,
  ): Promise<CloudProject>;
  listEnabledApis(
    token: string,
    projectId: string,
    input: { pageSize?: number; pageToken?: string },
  ): Promise<CloudPage<CloudApiState>>;
}

export function createProjectsAdapter(
  transport: WorkspaceTransport,
  now: () => string,
): ProjectsAdapter {
  return {
    async listProjects(token, input) {
      const params = new URLSearchParams({
        pageSize: String(Math.min(input.pageSize ?? 25, 100)),
      });
      if (input.pageToken) params.set('pageToken', input.pageToken);
      const result = await requestGoogleJson<{
        projects?: ApiProject[];
        nextPageToken?: string;
      }>(
        transport,
        {
          method: 'GET',
          url: `${RESOURCE_MANAGER}/projects?${params.toString()}`,
          accessToken: token,
        },
        'google-cloud',
      );
      const observedAt = now();
      return {
        items: (result.projects ?? []).map((project) =>
          mapProject(project, observedAt, input.allowlist),
        ),
        nextPageToken: result.nextPageToken ?? null,
        observedAt,
      };
    },

    async getProject(token, projectId, allowlist) {
      const result = await requestGoogleJson<ApiProject>(
        transport,
        {
          method: 'GET',
          url: `${RESOURCE_MANAGER}/projects/${encodeURIComponent(projectId)}`,
          accessToken: token,
        },
        'google-cloud',
      );
      return mapProject(result, now(), allowlist);
    },

    async listEnabledApis(token, projectId, input) {
      const params = new URLSearchParams({
        filter: 'state:ENABLED',
        pageSize: String(Math.min(input.pageSize ?? 50, 100)),
      });
      if (input.pageToken) params.set('pageToken', input.pageToken);
      const result = await requestGoogleJson<{
        services?: {
          name?: string;
          state?: string;
          config?: { name?: string; title?: string; documentation?: { url?: string } };
        }[];
        nextPageToken?: string;
      }>(
        transport,
        {
          method: 'GET',
          url: `${SERVICE_USAGE}/projects/${encodeURIComponent(projectId)}/services?${params.toString()}`,
          accessToken: token,
        },
        'google-cloud',
      );
      const observedAt = now();
      const items = (result.services ?? []).map((service) => ({
        name: service.config?.name ?? service.name?.split('/').pop() ?? 'unknown',
        state: service.state ?? 'UNKNOWN',
        title: service.config?.title ?? null,
        documentationUrl: service.config?.documentation?.url ?? null,
      }));
      return {
        items,
        nextPageToken: result.nextPageToken ?? null,
        sourceApi: 'Service Usage API v1',
        observedAt,
        truncated: Boolean(result.nextPageToken),
      };
    },
  };
}
