import { describe, expect, it, vi } from 'vitest';

import type { GoogleIntegrationService, GoogleIntegrationStatus } from '@/lib/modules/google';
import { googleServiceCatalog } from '@/lib/modules/google/catalog';
import type { GoogleRepository } from '@/lib/modules/google/repository';
import type { DocumentRepository } from '@/lib/modules/documents';
import {
  createPersonalService,
  PERSONAL_OAUTH_SCOPES,
  PERSONAL_SERVICES,
} from '@/lib/modules/google-personal';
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
    services: PERSONAL_SERVICES.map((definition) => ({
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
      implemented: 4,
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

function fakeRepository() {
  const events: { eventType: string; outcome: string }[] = [];
  const repository = {
    getConnection: vi.fn(() =>
      Promise.resolve({
        id: 'connection-1',
        ownerId: 'owner-1',
        email: 'owner@example.com',
        name: null,
        picture: null,
        scopes: Object.values(PERSONAL_OAUTH_SCOPES).join(' '),
        status: 'connected',
        connectedAt: '2026-12-01T00:00:00.000Z',
        lastVerifiedAt: null,
        lastErrorCode: null,
        metadata: {},
        revokedAt: null,
        encryptedAccessToken: 'encrypted',
        encryptedRefreshToken: null,
        accessTokenExpiresAt: null,
      }),
    ),
    saveService: vi.fn(() => Promise.resolve(undefined)),
    markConnectionVerified: vi.fn(() => Promise.resolve(undefined)),
    recordEvent: vi.fn((_owner: string, eventType: string, outcome: string) => {
      events.push({ eventType, outcome });
      return Promise.resolve(undefined);
    }),
  };
  return { repository: repository as unknown as GoogleRepository, events };
}

function fakeDocuments() {
  return {
    list: vi.fn(() => Promise.resolve({ items: [], total: 0 })),
    search: vi.fn(() => Promise.resolve([])),
    ingest: vi.fn(() =>
      Promise.resolve({
        status: 'indexed',
        detail: 'Indexed.',
        document: { id: 'document-1' },
      }),
    ),
    removeLocalIndex: vi.fn(() => Promise.resolve(true)),
  } as unknown as DocumentRepository;
}

const allScopes = Object.values(PERSONAL_OAUTH_SCOPES);

describe('Google personal service status', () => {
  it('reports blocked services honestly when Google is not connected', async () => {
    const service = createPersonalService({
      google: fakeGoogle(googleStatus({ connected: false })),
      googleRepository: fakeRepository().repository,
      documents: fakeDocuments(),
      transport: transport(() => response(500, { error: { message: 'unused' } })),
    });
    const status = await service.status('owner-1');
    expect(status.account.connected).toBe(false);
    expect(status.services).toHaveLength(4);
    expect(status.services.every((entry) => entry.runtimeAvailability === 'blocked')).toBe(true);
    expect(status.readyOperations).toHaveLength(0);
  });

  it('reports only scope-ready services as ready and marks verified services', async () => {
    const google = fakeGoogle(
      googleStatus({
        connected: true,
        scopes: allScopes,
        verified: ['gmail'],
      }),
    );
    const service = createPersonalService({
      google,
      googleRepository: fakeRepository().repository,
      documents: fakeDocuments(),
      transport: transport(() => response(500, { error: { message: 'unused' } })),
    });
    const status = await service.status('owner-1');
    expect(status.services.every((entry) => entry.runtimeAvailability === 'ready')).toBe(true);
    expect(status.services.find((entry) => entry.id === 'gmail')?.verified).toBe(true);
    expect(status.services.find((entry) => entry.id === 'google-calendar')?.verified).toBe(false);
  });

  it('keeps a service blocked when a required scope is missing', async () => {
    const scopes = allScopes.filter((scope) => scope !== PERSONAL_OAUTH_SCOPES.gmailSend);
    const service = createPersonalService({
      google: fakeGoogle(googleStatus({ connected: true, scopes })),
      googleRepository: fakeRepository().repository,
      documents: fakeDocuments(),
      transport: transport(() => response(500, { error: { message: 'unused' } })),
    });
    const status = await service.status('owner-1');
    expect(status.services.find((entry) => entry.id === 'gmail')?.runtimeAvailability).toBe(
      'blocked',
    );
    expect(
      status.services.find((entry) => entry.id === 'google-calendar')?.runtimeAvailability,
    ).toBe('ready');
  });
});

describe('Google personal service provider calls', () => {
  it('verifies Gmail with real profile and label reads', async () => {
    const fake = transport((request) => {
      if (request.url.endsWith('/profile')) {
        return response(200, {
          emailAddress: 'owner@example.com',
          messagesTotal: 10,
          threadsTotal: 8,
        });
      }
      if (request.url.endsWith('/labels')) {
        return response(200, { labels: [{ id: 'INBOX', name: 'INBOX', type: 'system' }] });
      }
      throw new Error(`Unexpected URL ${request.url}`);
    });
    const { repository, events } = fakeRepository();
    const service = createPersonalService({
      google: fakeGoogle(googleStatus({ connected: true, scopes: allScopes })),
      googleRepository: repository,
      documents: fakeDocuments(),
      transport: fake,
    });
    const result = await service.verify('owner-1', 'gmail');
    expect(result.verified).toBe(true);
    expect(result.detail).toContain('owner@example.com');
    expect(events.some((event) => event.eventType === 'google.personal.service.verified')).toBe(
      true,
    );
  });

  it('reports Gmail send as verified only after reading the SENT state', async () => {
    const fake = transport((request) => {
      if (request.url.endsWith('/messages/send'))
        return response(200, { id: 'sent-1', threadId: 't1' });
      if (request.url.includes('/messages/sent-1?')) {
        return response(200, {
          id: 'sent-1',
          threadId: 't1',
          labelIds: ['SENT'],
          payload: { headers: [{ name: 'Subject', value: 'Hello' }], body: { data: '' } },
        });
      }
      throw new Error(`Unexpected URL ${request.url}`);
    });
    const { repository } = fakeRepository();
    const service = createPersonalService({
      google: fakeGoogle(googleStatus({ connected: true, scopes: allScopes })),
      googleRepository: repository,
      documents: fakeDocuments(),
      transport: fake,
    });
    const result = await service.sendGmail('owner-1', {
      to: ['owner@example.com'],
      subject: 'Hello',
      body: 'Approved body',
    });
    expect(result.verified).toBe(true);
    expect(result.detail).toContain('SENT');
  });

  it('does not claim a send when the confirmation read fails', async () => {
    const fake = transport((request) => {
      if (request.url.endsWith('/messages/send'))
        return response(200, { id: 'sent-1', threadId: 't1' });
      if (request.url.includes('/messages/sent-1?'))
        return response(500, { error: { message: 'read failed' } });
      throw new Error(`Unexpected URL ${request.url}`);
    });
    const service = createPersonalService({
      google: fakeGoogle(googleStatus({ connected: true, scopes: allScopes })),
      googleRepository: fakeRepository().repository,
      documents: fakeDocuments(),
      transport: fake,
    });
    const result = await service.sendGmail('owner-1', {
      to: ['owner@example.com'],
      subject: 'Hello',
      body: 'Approved body',
    });
    expect(result.verified).toBe(false);
    expect(result.message).toBeNull();
    expect(result.detail).toContain('could not re-read');
    expect(fake.calls.filter((call) => call.url.endsWith('/messages/send'))).toHaveLength(1);
  });

  it('preserves omitted contact fields during an approved update', async () => {
    const person = {
      resourceName: 'people/c1',
      etag: 'etag-1',
      names: [{ displayName: 'Ada Lovelace', givenName: 'Ada', familyName: 'Lovelace' }],
      emailAddresses: [{ value: 'ada@example.com', type: 'work' }],
      phoneNumbers: [{ value: '+1-555-0100' }],
    };
    let patchBody: Record<string, unknown> | null = null;
    const fake = transport((request) => {
      if (request.method === 'GET') return response(200, person);
      if (request.method === 'PATCH') {
        patchBody = JSON.parse(String(request.body)) as Record<string, unknown>;
        return response(200, {
          ...person,
          phoneNumbers: [{ value: '+1-555-0101' }],
        });
      }
      throw new Error(`Unexpected request ${request.method} ${request.url}`);
    });
    const service = createPersonalService({
      google: fakeGoogle(googleStatus({ connected: true, scopes: allScopes })),
      googleRepository: fakeRepository().repository,
      documents: fakeDocuments(),
      transport: fake,
    });
    const result = await service.updateContact('owner-1', {
      resourceName: 'people/c1',
      phones: [{ value: '+1-555-0101' }],
    });
    expect(result.verified).toBe(true);
    expect(result.resource.emails[0]?.value).toBe('ada@example.com');
    expect(result.resource.displayName).toBe('Ada Lovelace');
    expect(patchBody).toMatchObject({
      etag: 'etag-1',
      names: [{ displayName: 'Ada Lovelace', givenName: 'Ada', familyName: 'Lovelace' }],
      emailAddresses: [{ value: 'ada@example.com', type: 'work' }],
      phoneNumbers: [{ value: '+1-555-0101' }],
    });
  });

  it('assembles a daily briefing from real sources and names an unavailable source', async () => {
    const fake = transport((request) => {
      if (request.url.includes('/calendar/v3/calendars/primary/events?')) {
        return response(200, {
          items: [
            {
              id: 'event-1',
              summary: 'Project review',
              start: { dateTime: '2026-12-08T10:00:00Z' },
              end: { dateTime: '2026-12-08T11:00:00Z' },
            },
          ],
        });
      }
      if (request.url.endsWith('/tasks/v1/users/@me/lists?maxResults=100')) {
        return response(200, { items: [{ id: 'list-1', title: 'Work' }] });
      }
      if (request.url.includes('/lists/list-1/tasks?')) {
        return response(200, {
          items: [
            { id: 'task-1', title: 'Old task', status: 'needsAction', due: '2026-12-01T00:00:00Z' },
            { id: 'task-2', title: 'Due soon', status: 'needsAction', due: '2026-12-09T00:00:00Z' },
          ],
        });
      }
      if (request.url.includes('/gmail/v1/users/me/messages?')) {
        return response(500, { error: { message: 'Gmail unavailable' } });
      }
      throw new Error(`Unexpected URL ${request.url}`);
    });
    const service = createPersonalService({
      google: fakeGoogle(googleStatus({ connected: true, scopes: allScopes })),
      googleRepository: fakeRepository().repository,
      documents: fakeDocuments(),
      transport: fake,
      now: () => '2026-12-08T09:00:00.000Z',
    });
    const briefing = await service.dailyBriefing('owner-1', { timeZone: 'UTC' });
    expect(briefing.calendar.events).toHaveLength(1);
    expect(briefing.tasks.overdue[0]?.id).toBe('task-1');
    expect(briefing.tasks.dueSoon[0]?.id).toBe('task-2');
    expect(briefing.email.unreadImportant).toHaveLength(0);
    expect(briefing.unavailable).toContain('Gmail');
    expect(briefing.sources.find((source) => source.source === 'gmail')?.available).toBe(false);
  });
});
