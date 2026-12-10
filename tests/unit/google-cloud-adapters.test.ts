import { generateKeyPairSync } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';

import type { GoogleIntegrationService, GoogleIntegrationStatus } from '@/lib/modules/google';
import { googleServiceCatalog } from '@/lib/modules/google/catalog';
import type { GoogleRepository } from '@/lib/modules/google/repository';
import {
  CLOUD_OAUTH_SCOPES,
  CLOUD_SERVICES,
  createGoogleCloudService,
  createServiceAccountTokenProvider,
  parseServiceAccountJson,
} from '@/lib/modules/google-cloud';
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

function statusFor(): GoogleIntegrationStatus {
  const scopes = Object.values(CLOUD_OAUTH_SCOPES);
  return {
    config: {
      configured: true,
      source: 'environment',
      clientId: null,
      clientIdMasked: null,
      clientSecretConfigured: true,
      clientSecretMasked: null,
      redirectUri: null,
      status: 'configured_unverified',
      verifiedAt: null,
      lastErrorCode: null,
      missing: [],
      tokenEncryptionConfigured: true,
    },
    account: {
      connected: true,
      email: 'owner@example.com',
      name: null,
      picture: null,
      scopes,
      connectedAt: '2026-12-01T00:00:00.000Z',
      lastVerifiedAt: null,
      expired: false,
      revoked: false,
      lastErrorCode: null,
    },
    services: CLOUD_SERVICES.map((definition) => ({
      ...googleServiceCatalog.find((entry) => entry.id === definition.id)!,
      connectionState: 'connected' as const,
      grantedScopes: scopes,
      missingScopes: [],
      connectedAt: '2026-12-01T00:00:00.000Z',
      lastVerifiedAt: '2026-12-01T01:00:00.000Z',
      lastErrorCode: null,
      runtimeAvailability: 'ready' as const,
      stateDetail: 'Test state',
    })),
    counts: {
      connected: 1,
      verified: CLOUD_SERVICES.length,
      implemented: CLOUD_SERVICES.length,
      needsSetup: 0,
    },
  };
}

function repository(): GoogleRepository {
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

function google(): GoogleIntegrationService {
  return {
    status: vi.fn(() => Promise.resolve(statusFor())),
    accessToken: vi.fn(() => Promise.resolve('oauth-token')),
  } as unknown as GoogleIntegrationService;
}

describe('Google Cloud adapters', () => {
  it('validates service-account JSON and signs a token without exposing the private key', async () => {
    const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const raw = JSON.stringify({
      type: 'service_account',
      client_email: 'ops@demo.iam.gserviceaccount.com',
      private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
      project_id: 'demo-project',
    });
    const config = parseServiceAccountJson(raw);
    expect(config?.clientEmail).toBe('ops@demo.iam.gserviceaccount.com');

    const fetcher = vi.fn((_url: RequestInfo | URL, _init?: RequestInit) =>
      Promise.resolve(new Response(JSON.stringify({ access_token: 'sa-token', expires_in: 3600 }))),
    );
    const provider = createServiceAccountTokenProvider({ config, fetcher });
    await expect(provider.accessToken()).resolves.toBe('sa-token');
    const request = fetcher.mock.calls[0]?.[1];
    const body = typeof request?.body === 'string' ? request.body : '';
    expect(body).toContain('grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer');
    expect(body).not.toContain('BEGIN PRIVATE KEY');
    await expect(provider.accessToken()).resolves.toBe('sa-token');
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('returns an unknown state when a mutation read-back fails', async () => {
    const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const api = transport((request) => {
      if (request.method === 'POST' && request.url.includes('/upload/')) {
        return response(200, { name: 'docs/hello.txt', size: '5' });
      }
      if (request.method === 'GET' && request.url.endsWith('/b/demo-bucket')) {
        return response(200, { name: 'demo-bucket', projectNumber: '1' });
      }
      if (request.method === 'GET' && request.url.includes('/b/demo-bucket/o/')) {
        return response(500, { error: { message: 'read-back unavailable' } });
      }
      return response(404, { error: { message: 'not found' } });
    });
    const fetcher = vi.fn(() =>
      Promise.resolve(new Response(JSON.stringify({ access_token: 'sa-token', expires_in: 3600 }))),
    );
    const service = createGoogleCloudService({
      google: google(),
      googleRepository: repository(),
      transport: api,
      fetcher: fetcher as unknown as typeof fetch,
      env: { NODE_ENV: 'test' },
      serviceAccount: {
        clientEmail: 'ops@demo.iam.gserviceaccount.com',
        privateKey: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
        projectId: 'demo-project',
        tokenUri: 'https://oauth2.googleapis.com/token',
      },
    });
    const result = await service.uploadObject('owner-1', {
      bucket: 'demo-bucket',
      objectName: 'docs/hello.txt',
      contentType: 'text/plain',
      contentBase64: Buffer.from('hello').toString('base64'),
    });
    expect(result).toMatchObject({ mutating: true, verified: false });
    expect(result.detail).toMatch(/read-back failed/i);
  });

  it('does not probe a custom Hosting domain', async () => {
    const api = transport((request) => {
      if (request.url.includes('/sites')) {
        return response(200, {
          sites: [{ name: 'projects/demo/sites/custom', defaultUrl: 'https://example.com' }],
        });
      }
      if (request.url.includes('/releases')) return response(200, { releases: [] });
      return response(404, { error: { message: 'not found' } });
    });
    const fetcher = vi.fn(() => Promise.resolve(new Response(null, { status: 200 })));
    const service = createGoogleCloudService({
      google: google(),
      googleRepository: repository(),
      transport: api,
      fetcher,
      env: { NODE_ENV: 'test' },
    });
    const result = await service.inspectHosting('owner-1', 'demo-project');
    expect(result.reachability[0]?.checked).toBe(false);
    expect(result.reachability[0]?.detail).toMatch(/custom/i);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('verifies a Cloud Run deployment with an independent read-back', async () => {
    const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    let reads = 0;
    const api = transport((request) => {
      if (request.method === 'GET') {
        reads += 1;
        if (reads === 1) {
          return response(404, { error: { message: 'service not found' } });
        }
        return response(200, {
          name: 'projects/demo/locations/us-central1/services/demo',
          uri: 'https://demo.example.run.app',
          latestReadyRevision: 'demo-00002',
          conditions: [{ type: 'Ready', status: 'CONDITION_SUCCEEDED' }],
        });
      }
      if (request.method === 'POST') {
        return response(200, {
          name: 'projects/demo/locations/us-central1/services/demo',
          latestCreatedRevision: 'demo-00002',
          conditions: [{ type: 'Ready', status: 'CONDITION_PENDING' }],
        });
      }
      return response(405, {});
    });
    const fetcher = vi.fn(() =>
      Promise.resolve(new Response(JSON.stringify({ access_token: 'sa-token', expires_in: 3600 }))),
    );
    const service = createGoogleCloudService({
      google: google(),
      googleRepository: repository(),
      transport: api,
      fetcher: fetcher as unknown as typeof fetch,
      env: { NODE_ENV: 'test' },
      serviceAccount: {
        clientEmail: 'ops@demo.iam.gserviceaccount.com',
        privateKey: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
        projectId: 'demo-project',
        tokenUri: 'https://oauth2.googleapis.com/token',
      },
    });
    const result = await service.deployRun('owner-1', {
      projectId: 'demo-project',
      region: 'us-central1',
      serviceName: 'demo',
      image: 'us-docker.pkg.dev/demo/repo/image:tag',
    });
    expect(result.mutating).toBe(true);
    expect(result.verified).toBe(true);
    expect(api.calls.some((call) => call.method === 'POST')).toBe(true);
    expect(api.calls.filter((call) => call.method === 'GET')).toHaveLength(2);
    expect(result.detail).toMatch(/ready revision/i);
  });
});
