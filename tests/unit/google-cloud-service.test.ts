import { describe, expect, it, vi } from 'vitest';

import type { GoogleIntegrationService, GoogleIntegrationStatus } from '@/lib/modules/google';
import { googleServiceCatalog } from '@/lib/modules/google/catalog';
import type { GoogleRepository } from '@/lib/modules/google/repository';
import {
  CLOUD_OAUTH_SCOPES,
  CLOUD_SERVICES,
  createGoogleCloudService,
} from '@/lib/modules/google-cloud';
import { CLOUD_JOB_TYPES } from '@/lib/modules/jobs/cloud-jobs';
import type {
  WorkspaceRawResponse,
  WorkspaceRequest,
  WorkspaceTransport,
} from '@/lib/modules/google-workspace/transport';

function response(status: number, body: unknown): WorkspaceRawResponse {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  return {
    status,
    ok: status >= 200 && status < 300,
    contentType: 'application/json',
    header: () => null,
    text: () => Promise.resolve(text),
    bytes: () => Promise.resolve(new TextEncoder().encode(text)),
  };
}

function transport(
  handler: (request: WorkspaceRequest) => WorkspaceRawResponse,
): WorkspaceTransport & { calls: WorkspaceRequest[] } {
  const calls: WorkspaceRequest[] = [];
  return {
    calls,
    request(input) {
      calls.push(input);
      return Promise.resolve(handler(input));
    },
  };
}

function googleStatus(options: {
  connected: boolean;
  scopes?: string[];
  verified?: string[];
}): GoogleIntegrationStatus {
  const granted = options.scopes ?? [];
  const verified = new Set(options.verified ?? []);
  return {
    config: {
      configured: options.connected,
      source: options.connected ? 'environment' : 'unconfigured',
      clientId: null,
      clientIdMasked: null,
      clientSecretConfigured: options.connected,
      clientSecretMasked: null,
      redirectUri: null,
      status: options.connected ? 'configured_unverified' : 'unconfigured',
      verifiedAt: null,
      lastErrorCode: null,
      missing: [],
      tokenEncryptionConfigured: true,
    },
    account: {
      connected: options.connected,
      email: options.connected ? 'owner@example.com' : null,
      name: null,
      picture: null,
      scopes: granted,
      connectedAt: options.connected ? '2026-12-01T00:00:00.000Z' : null,
      lastVerifiedAt: null,
      expired: false,
      revoked: false,
      lastErrorCode: null,
    },
    services: CLOUD_SERVICES.map((definition) => ({
      ...googleServiceCatalog.find((entry) => entry.id === definition.id)!,
      connectionState: verified.has(definition.id)
        ? ('connected' as const)
        : options.connected
          ? ('connected_unverified' as const)
          : ('not_connected' as const),
      grantedScopes: granted,
      missingScopes: definition.scopes.filter((scope) => !granted.includes(scope)),
      connectedAt: options.connected ? '2026-12-01T00:00:00.000Z' : null,
      lastVerifiedAt: verified.has(definition.id) ? '2026-12-01T01:00:00.000Z' : null,
      lastErrorCode: null,
      runtimeAvailability:
        options.connected && definition.scopes.every((scope) => granted.includes(scope))
          ? ('ready' as const)
          : ('blocked' as const),
      stateDetail: 'Test state',
    })),
    counts: {
      connected: options.connected ? 1 : 0,
      verified: verified.size,
      implemented: CLOUD_SERVICES.length,
      needsSetup: 0,
    },
  };
}

function fakeGoogle(
  status: GoogleIntegrationStatus,
  token = 'access-token',
): GoogleIntegrationService {
  return {
    status: vi.fn(() => Promise.resolve(status)),
    accessToken: vi.fn(() => Promise.resolve(token)),
  } as unknown as GoogleIntegrationService;
}

function fakeRepository(): GoogleRepository {
  return {
    getConnection: vi.fn(() =>
      Promise.resolve({
        ownerId: 'owner-1',
        scopes: Object.values(CLOUD_OAUTH_SCOPES).join(' '),
        revokedAt: null,
        status: 'connected',
      }),
    ),
    saveService: vi.fn(() => Promise.resolve(undefined)),
    markConnectionVerified: vi.fn(() => Promise.resolve(undefined)),
    recordEvent: vi.fn(() => Promise.resolve(undefined)),
  } as unknown as GoogleRepository;
}

function serviceFor(options: {
  transport: WorkspaceTransport;
  status?: GoogleIntegrationStatus;
  env?: NodeJS.ProcessEnv;
}) {
  return createGoogleCloudService({
    google: fakeGoogle(
      options.status ??
        googleStatus({
          connected: true,
          scopes: Object.values(CLOUD_OAUTH_SCOPES),
          verified: ['google-cloud', 'google-cloud-logging', 'google-cloud-build'],
        }),
    ),
    googleRepository: fakeRepository(),
    transport: options.transport,
    env: { NODE_ENV: 'test', ...options.env },
    fetcher: vi.fn(() => Promise.resolve(new Response(null, { status: 200 }))),
  });
}

describe('Google Cloud service', () => {
  it('refuses to construct with an invalid project allowlist', () => {
    expect(() =>
      serviceFor({
        transport: transport(() => response(200, {})),
        env: { NODE_ENV: 'test', GOOGLE_CLOUD_PROJECT_ALLOWLIST: 'Invalid_Project' },
      }),
    ).toThrow(/allowlist/i);
  });

  it('reports scope readiness without inventing verification', async () => {
    const service = serviceFor({
      transport: transport(() => response(200, {})),
      status: googleStatus({
        connected: true,
        scopes: Object.values(CLOUD_OAUTH_SCOPES),
      }),
    });
    const status = await service.status('owner-1');
    expect(status.services.every((entry) => entry.runtimeAvailability === 'ready')).toBe(true);
    expect(status.services.every((entry) => entry.verified === false)).toBe(true);
    expect(
      status.readyOperations.some((entry) => entry.operation === 'google.cloud.projects.list'),
    ).toBe(true);
    expect(
      status.readyOperations.some((entry) => entry.operation === 'google.cloud.run.deploy'),
    ).toBe(false);
  });

  it('lists projects with the owner OAuth token and enforces the allowlist', async () => {
    const api = transport((request) => {
      expect(request.url).toContain('cloudresourcemanager.googleapis.com/v1/projects');
      expect(request.accessToken).toBe('access-token');
      return response(200, {
        projects: [
          {
            projectId: 'allowed-project',
            projectNumber: '1',
            name: 'Allowed',
            lifecycleState: 'ACTIVE',
          },
          {
            projectId: 'blocked-project',
            projectNumber: '2',
            name: 'Blocked',
            lifecycleState: 'ACTIVE',
          },
        ],
      });
    });
    const service = serviceFor({
      transport: api,
      env: { NODE_ENV: 'test', GOOGLE_CLOUD_PROJECT_ALLOWLIST: 'allowed-project' },
    });
    const list = await service.listProjects('owner-1');
    expect(list.items).toHaveLength(1);
    expect(list.items[0]?.projectId).toBe('allowed-project');
    expect(list.items[0]?.allowedByPolicy).toBe(true);
    await expect(service.inspectProject('owner-1', 'blocked-project')).rejects.toThrow(
      /allowlist/i,
    );
  });

  it('rejects a bucket that does not belong to an allowlisted project', async () => {
    const api = transport((request) => {
      if (request.url.includes('/storage/v1/b/other-bucket')) {
        return response(200, { name: 'other-bucket', projectNumber: '2' });
      }
      if (request.url.includes('/projects/allowed-project')) {
        return response(200, {
          projectId: 'allowed-project',
          projectNumber: '1',
          name: 'Allowed',
          lifecycleState: 'ACTIVE',
        });
      }
      return response(404, { error: { message: 'not found' } });
    });
    const service = serviceFor({
      transport: api,
      env: { NODE_ENV: 'test', GOOGLE_CLOUD_PROJECT_ALLOWLIST: 'allowed-project' },
    });
    await expect(service.getBucket('owner-1', 'other-bucket')).rejects.toThrow(/allowlist/i);
  });

  it('redacts secrets and personal data from bounded log evidence', async () => {
    const api = transport(() =>
      response(200, {
        entries: [
          {
            insertId: 'entry-1',
            timestamp: '2026-12-08T00:00:00.000Z',
            severity: 'ERROR',
            logName: 'projects/demo/logs/app',
            resource: { type: 'cloud_run_revision', labels: { service_name: 'demo' } },
            textPayload: 'owner@example.com failed with Bearer abc.def and api_key=super-secret',
          },
        ],
      }),
    );
    const service = serviceFor({
      transport: api,
      status: googleStatus({
        connected: true,
        scopes: Object.values(CLOUD_OAUTH_SCOPES),
        verified: ['google-cloud-logging'],
      }),
    });
    const result = await service.searchLogs('owner-1', { projectId: 'allowed-project' });
    expect(result.entries[0]?.message).not.toContain('owner@example.com');
    expect(result.entries[0]?.message).not.toContain('abc.def');
    expect(result.entries[0]?.message).not.toContain('super-secret');
    expect(result.redactionsApplied).toBeGreaterThan(0);
  });

  it('blocks mutations without the operations service account', async () => {
    const service = serviceFor({
      transport: transport(() => response(200, {})),
    });
    await expect(
      service.deployRun('owner-1', {
        projectId: 'allowed-project',
        region: 'us-central1',
        serviceName: 'demo',
        image: 'us-docker.pkg.dev/demo/repo/image:tag',
      }),
    ).rejects.toThrow(/service account/i);
  });

  it('requires the allowlist before any provider call', async () => {
    const api = transport(() => response(200, { projects: [] }));
    const service = serviceFor({
      transport: api,
      env: { NODE_ENV: 'test', GOOGLE_CLOUD_PROJECT_ALLOWLIST: 'allowed-project' },
    });
    await expect(service.listBuilds('owner-1', { projectId: 'other-project' })).rejects.toThrow(
      /allowlist/i,
    );
    expect(api.calls).toHaveLength(0);
  });

  it('registers every Cloud operation as an approval-aware durable job', () => {
    expect(CLOUD_JOB_TYPES).toHaveLength(27);
    for (const type of CLOUD_JOB_TYPES) {
      expect(type.runnable).toBe(true);
      if (/\.(deploy|delete|create)$/.test(type.id)) {
        expect(type.approvalPolicy, type.id).toBe('required');
      }
    }
  });
});
