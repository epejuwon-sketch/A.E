import { describe, expect, it, vi } from 'vitest';

import { createWorkspaceService } from '@/lib/modules/google-workspace/service';
import { WORKSPACE_OAUTH_SCOPES } from '@/lib/modules/google-workspace/catalog';
import type {
  WorkspaceRawResponse,
  WorkspaceRequest,
  WorkspaceTransport,
} from '@/lib/modules/google-workspace/transport';
import type { GoogleIntegrationService, GoogleIntegrationStatus } from '@/lib/modules/google';
import type { DriveService, DriveStatus } from '@/lib/modules/google-drive';
import type { GoogleRepository } from '@/lib/modules/google/repository';
import type { DocumentRepository } from '@/lib/modules/documents';

function response(status: number, body: unknown): WorkspaceRawResponse {
  const text = JSON.stringify(body);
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
): WorkspaceTransport & {
  calls: WorkspaceRequest[];
} {
  const calls: WorkspaceRequest[] = [];
  return {
    calls,
    request(input) {
      calls.push(input);
      return Promise.resolve(handler(input));
    },
  };
}

function googleStatus(overrides: Partial<GoogleIntegrationStatus> = {}): GoogleIntegrationStatus {
  return {
    account: {
      connected: true,
      email: 'owner@example.com',
      scopes: [
        WORKSPACE_OAUTH_SCOPES.drive,
        WORKSPACE_OAUTH_SCOPES.driveFile,
        WORKSPACE_OAUTH_SCOPES.documents,
        WORKSPACE_OAUTH_SCOPES.spreadsheets,
        WORKSPACE_OAUTH_SCOPES.presentations,
        WORKSPACE_OAUTH_SCOPES.formsBody,
        WORKSPACE_OAUTH_SCOPES.formsBodyReadonly,
        WORKSPACE_OAUTH_SCOPES.formsResponsesReadonly,
      ],
      expired: false,
      revoked: false,
    },
    services: [
      {
        id: 'google-drive',
        connectionState: 'connected',
        lastVerifiedAt: null,
      },
      {
        id: 'google-docs',
        connectionState: 'connected',
        lastVerifiedAt: null,
      },
    ],
    ...overrides,
  } as GoogleIntegrationStatus;
}

function fakeGoogle(status: GoogleIntegrationStatus, token = 'access-token') {
  return {
    status: vi.fn(() => Promise.resolve(status)),
    accessToken: vi.fn(() => Promise.resolve(token)),
  } as unknown as GoogleIntegrationService;
}

function fakeLegacyDrive(): DriveService {
  const status: DriveStatus = {
    state: 'unconfigured',
    configured: false,
    connected: false,
    verified: false,
    detail: 'No legacy Drive connection.',
    accountLabel: null,
    scopes: [],
    connectedAt: null,
    lastVerifiedAt: null,
    missing: [],
    indexedDocuments: 0,
  };
  return { status: vi.fn(() => Promise.resolve(status)) } as unknown as DriveService;
}

function fakeRepository() {
  const saved: unknown[] = [];
  const events: unknown[] = [];
  const repository = {
    getConnection: vi.fn(() =>
      Promise.resolve({
        id: 'connection-1',
        ownerId: 'owner-1',
        revokedAt: null,
        scopes: [WORKSPACE_OAUTH_SCOPES.drive, WORKSPACE_OAUTH_SCOPES.documents],
      }),
    ),
    saveService: vi.fn((record: unknown) => {
      saved.push(record);
      return Promise.resolve(record);
    }),
    markConnectionVerified: vi.fn(() => Promise.resolve()),
    recordEvent: vi.fn((...args: unknown[]) => {
      events.push(args);
      return Promise.resolve();
    }),
  } as unknown as GoogleRepository;
  return { repository, saved, events };
}

const documents = {
  list: vi.fn(() => Promise.resolve({ items: [], total: 0 })),
  removeLocalIndex: vi.fn(() => Promise.resolve(true)),
  ingest: vi.fn(),
} as unknown as DocumentRepository;

describe('Workspace service authentication and status', () => {
  it('blocks operations before any provider call when scopes are missing', async () => {
    const fake = transport(() => response(500, { error: { message: 'should not run' } }));
    const status = googleStatus();
    status.account.scopes = [WORKSPACE_OAUTH_SCOPES.driveFile];
    const service = createWorkspaceService({
      google: fakeGoogle(status),
      legacyDrive: fakeLegacyDrive(),
      googleRepository: fakeRepository().repository,
      documents,
      transport: fake,
    });
    const workspaceStatus = await service.status('owner-1');
    expect(workspaceStatus.services.find((entry) => entry.id === 'google-docs')).toMatchObject({
      runtimeAvailability: 'blocked',
    });
    await expect(service.searchDrive('owner-1', { nameContains: 'proposal' })).rejects.toThrow(
      'missing required Google scopes',
    );
    expect(fake.calls).toHaveLength(0);
  });

  it('does not claim verification until a real provider call succeeds', async () => {
    const status = googleStatus();
    status.services = [
      { id: 'google-drive', connectionState: 'connected', lastVerifiedAt: null },
    ] as GoogleIntegrationStatus['services'];
    const fake = transport((request) => {
      if (request.url.includes('/drive/v3/files')) {
        return response(200, { files: [] });
      }
      return response(404, { error: { message: 'not found' } });
    });
    const repository = fakeRepository();
    const service = createWorkspaceService({
      google: fakeGoogle(status),
      legacyDrive: fakeLegacyDrive(),
      googleRepository: repository.repository,
      documents,
      transport: fake,
    });
    const result = await service.verify('owner-1', 'google-drive');
    expect(result.verified).toBe(true);
    expect(repository.saved).toHaveLength(1);
    expect(repository.saved[0]).toMatchObject({ serviceId: 'google-drive', status: 'connected' });
  });
});

describe('Workspace service document operations', () => {
  it('creates a doc, moves it, stamps idempotency, reads it back and records verification', async () => {
    const state = { text: '', revision: 1 };
    const fake = transport((request) => {
      if (request.method === 'GET' && request.url.includes('/drive/v3/files?')) {
        return response(200, { files: [] });
      }
      if (request.method === 'POST' && request.url.endsWith('/documents')) {
        return response(200, {
          documentId: 'doc-1',
          title: 'Proposal',
          revisionId: 'r1',
          body: { content: [] },
        });
      }
      if (request.method === 'POST' && request.url.includes('/documents/doc-1:batchUpdate')) {
        state.text += 'The approved body.';
        state.revision += 1;
        return response(200, { documentId: 'doc-1' });
      }
      if (request.method === 'PATCH' && request.url.includes('/drive/v3/files/doc-1')) {
        return response(200, {
          id: 'doc-1',
          name: 'Proposal',
          mimeType: 'application/vnd.google-apps.document',
          webViewLink: 'https://docs.google.com/document/d/doc-1/edit',
        });
      }
      if (request.method === 'GET' && request.url.endsWith('/documents/doc-1')) {
        return response(200, {
          documentId: 'doc-1',
          title: 'Proposal',
          revisionId: `r${state.revision}`,
          body: {
            content: [
              {
                endIndex: state.text.length + 1,
                paragraph: { elements: [{ textRun: { content: state.text } }] },
              },
            ],
          },
        });
      }
      return response(404, { error: { message: 'not found' } });
    });
    const repository = fakeRepository();
    const service = createWorkspaceService({
      google: fakeGoogle(googleStatus()),
      legacyDrive: fakeLegacyDrive(),
      googleRepository: repository.repository,
      documents,
      transport: fake,
      now: () => '2026-12-08T20:00:00.000Z',
    });
    const result = await service.createDoc(
      'owner-1',
      { title: 'Proposal', body: 'The approved body.', parentId: 'folder-1' },
      { idempotencyKey: 'workspace:operation:1' },
    );
    expect(result.verified).toBe(true);
    expect(result.resource.documentId).toBe('doc-1');
    expect(result.resource.text).toContain('The approved body.');
    expect(result.reused).toBe(false);
    const patches = fake.calls.filter((call) => call.method === 'PATCH');
    expect(patches.some((call) => call.url.includes('addParents=folder-1'))).toBe(true);
    expect(
      patches.some((call) => {
        const body = JSON.parse(String(call.body)) as { appProperties?: Record<string, string> };
        return body.appProperties?.aeOperationKey === 'workspace:operation:1';
      }),
    ).toBe(true);
    expect(repository.saved).toHaveLength(1);
    expect(
      repository.events.some((event) => String((event as unknown[])[1]).includes('docs.created')),
    ).toBe(true);
  });

  it('reuses an existing provider resource for a repeated idempotency key', async () => {
    const fake = transport((request) => {
      if (request.method === 'GET' && request.url.includes('/drive/v3/files?')) {
        return response(200, {
          files: [
            {
              id: 'doc-existing',
              name: 'Proposal',
              mimeType: 'application/vnd.google-apps.document',
            },
          ],
        });
      }
      if (request.method === 'GET' && request.url.endsWith('/documents/doc-existing')) {
        return response(200, {
          documentId: 'doc-existing',
          title: 'Proposal',
          revisionId: 'r9',
          body: {
            content: [
              {
                endIndex: 18,
                paragraph: { elements: [{ textRun: { content: 'Existing content' } }] },
              },
            ],
          },
        });
      }
      if (request.method === 'POST') {
        return response(500, { error: { message: 'a duplicate was created' } });
      }
      return response(404, { error: { message: 'not found' } });
    });
    const service = createWorkspaceService({
      google: fakeGoogle(googleStatus()),
      legacyDrive: fakeLegacyDrive(),
      googleRepository: fakeRepository().repository,
      documents,
      transport: fake,
    });
    const result = await service.createDoc(
      'owner-1',
      { title: 'Proposal' },
      { idempotencyKey: 'workspace:operation:2' },
    );
    expect(result.reused).toBe(true);
    expect(result.resource.documentId).toBe('doc-existing');
    expect(fake.calls.some((call) => call.method === 'POST')).toBe(false);
  });
});
