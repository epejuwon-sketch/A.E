import {
  requestGoogleJson,
  type WorkspaceTransport,
} from '@/lib/modules/google-workspace/transport';

import type {
  CloudFirebaseApp,
  CloudFirebaseProject,
  CloudHostingRelease,
  CloudHostingSite,
  CloudPage,
} from '../types';

const FIREBASE = 'https://firebase.googleapis.com/v1beta1';
const HOSTING = 'https://firebasehosting.googleapis.com/v1beta1';

interface ApiProject {
  projectId?: string;
  projectNumber?: string;
  displayName?: string;
  state?: string;
  resources?: Record<string, string>;
}

interface ApiWebApp {
  appId?: string;
  displayName?: string;
  namespace?: string;
}

interface ApiAndroidApp {
  appId?: string;
  displayName?: string;
  packageName?: string;
}

interface ApiIosApp {
  appId?: string;
  displayName?: string;
  bundleId?: string;
}

interface ApiSite {
  name?: string;
  defaultUrl?: string;
  appId?: string;
  type?: string;
}

interface ApiRelease {
  name?: string;
  type?: string;
  releaseTime?: string;
  message?: string;
  version?: { name?: string; status?: string };
}

function basename(value: string | undefined): string {
  return value?.split('/').filter(Boolean).at(-1) ?? 'unknown';
}

function mapProject(project: ApiProject, observedAt: string): CloudFirebaseProject {
  return {
    projectId: project.projectId ?? 'unknown',
    displayName: project.displayName ?? project.projectId ?? 'Unnamed Firebase project',
    state: project.state ?? 'UNKNOWN',
    projectNumber: project.projectNumber ?? null,
    resources: project.resources ?? {},
    sourceApi: 'Firebase Management API v1beta1',
    observedAt,
  };
}

export interface FirebaseAdapter {
  listProjects(
    token: string,
    input: { pageSize?: number; pageToken?: string },
  ): Promise<CloudPage<CloudFirebaseProject>>;
  getProject(token: string, projectId: string): Promise<CloudFirebaseProject>;
  listApps(token: string, projectId: string): Promise<CloudFirebaseApp[]>;
  listSites(token: string, projectId: string): Promise<CloudHostingSite[]>;
  listReleases(
    token: string,
    input: { projectId: string; siteId: string; pageSize?: number },
  ): Promise<CloudHostingRelease[]>;
}

export function createFirebaseAdapter(
  transport: WorkspaceTransport,
  now: () => string,
): FirebaseAdapter {
  return {
    async listProjects(token, input) {
      const params = new URLSearchParams({
        pageSize: String(Math.min(input.pageSize ?? 25, 100)),
      });
      if (input.pageToken) params.set('pageToken', input.pageToken);
      const result = await requestGoogleJson<{
        projects?: ApiProject[];
        results?: ApiProject[];
        nextPageToken?: string;
      }>(
        transport,
        {
          method: 'GET',
          url: `${FIREBASE}/projects?${params.toString()}`,
          accessToken: token,
        },
        'firebase',
      );
      const observedAt = now();
      return {
        items: (result.projects ?? result.results ?? []).map((project) =>
          mapProject(project, observedAt),
        ),
        nextPageToken: result.nextPageToken ?? null,
        sourceApi: 'Firebase Management API v1beta1',
        observedAt,
        truncated: Boolean(result.nextPageToken),
      };
    },

    async getProject(token, projectId) {
      const result = await requestGoogleJson<ApiProject>(
        transport,
        {
          method: 'GET',
          url: `${FIREBASE}/projects/${encodeURIComponent(projectId)}`,
          accessToken: token,
        },
        'firebase',
      );
      return mapProject(result, now());
    },

    async listApps(token, projectId) {
      const root = `${FIREBASE}/projects/${encodeURIComponent(projectId)}`;
      const [web, android, ios] = await Promise.all([
        requestGoogleJson<{ apps?: ApiWebApp[] }>(
          transport,
          { method: 'GET', url: `${root}/webApps?pageSize=100`, accessToken: token },
          'firebase',
        ),
        requestGoogleJson<{ apps?: ApiAndroidApp[] }>(
          transport,
          { method: 'GET', url: `${root}/androidApps?pageSize=100`, accessToken: token },
          'firebase',
        ),
        requestGoogleJson<{ apps?: ApiIosApp[] }>(
          transport,
          { method: 'GET', url: `${root}/iosApps?pageSize=100`, accessToken: token },
          'firebase',
        ),
      ]);
      return [
        ...(web.apps ?? []).map((app): CloudFirebaseApp => ({
          appId: app.appId ?? 'unknown',
          displayName: app.displayName ?? null,
          platform: 'web',
          namespace: app.namespace ?? null,
          packageName: null,
          bundleId: null,
        })),
        ...(android.apps ?? []).map((app): CloudFirebaseApp => ({
          appId: app.appId ?? 'unknown',
          displayName: app.displayName ?? null,
          platform: 'android',
          namespace: null,
          packageName: app.packageName ?? null,
          bundleId: null,
        })),
        ...(ios.apps ?? []).map((app): CloudFirebaseApp => ({
          appId: app.appId ?? 'unknown',
          displayName: app.displayName ?? null,
          platform: 'ios',
          namespace: null,
          packageName: null,
          bundleId: app.bundleId ?? null,
        })),
      ];
    },

    async listSites(token, projectId) {
      const result = await requestGoogleJson<{ sites?: ApiSite[] }>(
        transport,
        {
          method: 'GET',
          url: `${HOSTING}/projects/${encodeURIComponent(projectId)}/sites?pageSize=100`,
          accessToken: token,
        },
        'firebase',
      );
      return (result.sites ?? []).map((site) => ({
        name: site.name ?? 'unknown',
        siteId: basename(site.name),
        defaultUrl: site.defaultUrl ?? null,
        appId: site.appId ?? null,
        type: site.type ?? null,
        sourceApi: 'Firebase Hosting API v1beta1',
      }));
    },

    async listReleases(token, input) {
      const siteId = input.siteId;
      const result = await requestGoogleJson<{ releases?: ApiRelease[] }>(
        transport,
        {
          method: 'GET',
          url: `${HOSTING}/projects/${encodeURIComponent(input.projectId)}/sites/${encodeURIComponent(siteId)}/releases?pageSize=${Math.min(input.pageSize ?? 25, 100)}`,
          accessToken: token,
        },
        'firebase',
      );
      return (result.releases ?? []).map((release) => ({
        name: release.name ?? 'unknown',
        siteId,
        type: release.type ?? 'unknown',
        status: release.version?.status ?? 'UNKNOWN',
        versionName: release.version?.name ?? null,
        releaseTime: release.releaseTime ?? null,
        message: release.message ?? null,
        sourceApi: 'Firebase Hosting API v1beta1',
      }));
    },
  };
}
