// @vitest-environment node
import type { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { openDatabase, runMigrations } from '@/lib/db';
import {
  createEmailIntelligenceService,
  createEmailRepository,
  GMAIL_READONLY_SCOPE,
  resetEmailLimitsForTests,
  type EmailIntelligenceService,
  type EmailJobsPort,
  type GmailMessageMetadata,
  type GmailProviderClient,
  type EmailScheduleInput,
} from '@/lib/modules/email-intelligence';
import {
  createGoogleRepository,
  type GoogleIntegrationStatus,
  type GoogleOAuthClient,
  type GoogleTokenSet,
} from '@/lib/modules/google';
import { WorkspaceError } from '@/lib/modules/google-workspace/errors';
import type { WaterflowBus } from '@/lib/modules/waterflow';

const OWNER = 'owner-email-test';
const KEY = 'test-encryption-key-with-at-least-32-chars';
const NOW = '2026-06-01T12:00:00.000Z';

let db: DatabaseSync;
let service: EmailIntelligenceService;
let google: ReturnType<typeof createGoogleRepository>;
let repo: ReturnType<typeof createEmailRepository>;
let profileCalls: number;
let revokeCalls: number;
let historyThrows: boolean;
let profileThrows: boolean;
let scope: string;
let subject: string;
let email: string;
let published: string[];

const messages: GmailMessageMetadata[] = [
  {
    id: 'm-playstation-welcome',
    threadId: 't1',
    from: 'PlayStation <no-reply@playstation.com>',
    subject: 'Welcome to PlayStation Network',
    date: null,
    internalDate: '2026-05-01T10:00:00.000Z',
    labelIds: ['INBOX'],
  },
  {
    id: 'm-netflix-receipt',
    threadId: 't2',
    from: 'Netflix <info@netflix.com>',
    subject: 'Your Netflix receipt',
    date: null,
    internalDate: '2026-05-02T10:00:00.000Z',
    labelIds: ['INBOX'],
  },
  {
    id: 'm-playstation-account',
    threadId: 't3',
    from: 'PlayStation <account@playstation.com>',
    subject: 'Your account was updated',
    date: null,
    internalDate: '2026-05-03T10:00:00.000Z',
    labelIds: ['INBOX'],
  },
  {
    id: 'm-youtube-welcome',
    threadId: 't4',
    from: 'YouTube <no-reply@youtube.com>',
    subject: 'Welcome to YouTube',
    date: null,
    internalDate: '2026-05-04T10:00:00.000Z',
    labelIds: ['INBOX'],
  },
  {
    id: 'm-spotify-marketing',
    threadId: 't5',
    from: 'Spotify <news@spotify.com>',
    subject: 'A special offer for your Spotify account',
    date: null,
    internalDate: '2026-05-05T10:00:00.000Z',
    labelIds: ['INBOX'],
  },
  {
    id: 'm-lookalike',
    threadId: 't6',
    from: 'No Reply <no-reply@playstation.com.evil.example>',
    subject: 'Welcome',
    date: null,
    internalDate: '2026-05-06T10:00:00.000Z',
    labelIds: ['INBOX'],
  },
];

const gmail: GmailProviderClient = {
  profile: () => {
    profileCalls += 1;
    if (profileThrows) {
      throw new WorkspaceError({
        code: 'forbidden',
        status: 403,
        message: 'Google denied gmail profile access.',
        providerCode: 'permission_denied',
        serviceId: 'gmail',
      });
    }
    return Promise.resolve({
      emailAddress: email,
      messagesTotal: messages.length,
      threadsTotal: messages.length,
      historyId: 'history-1',
    });
  },
  listMessageIds: () =>
    Promise.resolve({
      messageIds: messages.map((message) => message.id),
      nextPageToken: null,
    }),
  history: () => {
    if (historyThrows) {
      throw new WorkspaceError({
        code: 'not_found',
        status: 404,
        message: 'Google history is no longer available.',
        providerCode: 'not_found',
        serviceId: 'gmail',
      });
    }
    return Promise.resolve({
      messageIds: ['m-playstation-welcome', 'm-playstation-account'],
      historyId: 'history-2',
      nextPageToken: null,
    });
  },
  getMetadata: (_token, messageId) => {
    const message = messages.find((entry) => entry.id === messageId);
    if (!message) {
      return Promise.reject(
        new WorkspaceError({
          code: 'not_found',
          status: 404,
          message: 'Message not found.',
          providerCode: 'not_found',
          serviceId: 'gmail',
        }),
      );
    }
    return Promise.resolve(message);
  },
};

const oauth: GoogleOAuthClient = {
  authorizationUrl: ({ state, scopes }) =>
    `https://accounts.google.com/o/oauth2/v2/auth?state=${encodeURIComponent(state)}&scope=${encodeURIComponent(scopes.join(' '))}`,
  exchangeCode: () =>
    Promise.resolve({
      accessToken: 'access-token-value',
      refreshToken: 'refresh-token-value',
      expiresAt: '2026-06-01T13:00:00.000Z',
      scope,
      tokenType: 'Bearer',
    } satisfies GoogleTokenSet),
  refresh: () =>
    Promise.resolve({
      accessToken: 'refreshed-access-token',
      refreshToken: 'refresh-token-value',
      expiresAt: '2026-06-01T14:00:00.000Z',
      scope,
      tokenType: 'Bearer',
    } satisfies GoogleTokenSet),
  revoke: () => {
    revokeCalls += 1;
    return Promise.resolve();
  },
  userInfo: () =>
    Promise.resolve({
      subject,
      email,
      name: 'Test Owner',
      picture: null,
    }),
  verifyDrive: () => Promise.resolve(),
};

const jobs: EmailJobsPort = {
  createJob: () => Promise.resolve({ job: { id: 'job-1' }, deduplicated: false }),
  createSchedule: (_ownerId: string, input: EmailScheduleInput) =>
    Promise.resolve({
      id: `schedule-${input.scheduleKind}`,
      nextRunAt: '2026-06-02T09:00:00.000Z',
    }),
  updateSchedule: (_ownerId: string, id: string) =>
    Promise.resolve({ id, nextRunAt: '2026-06-02T09:00:00.000Z' }),
  cancelSchedule: () => Promise.resolve({ id: 'cancelled' }),
};

const bus = {
  publish: (envelope: { topic: string }) => {
    published.push(envelope.topic);
    return Promise.resolve(true);
  },
  subscribe: () => () => undefined,
  listenerCount: () => 0,
} as unknown as WaterflowBus;

function googleStatus(): GoogleIntegrationStatus {
  return {
    services: [
      {
        id: 'youtube',
        connectionState: 'connected',
        lastVerifiedAt: '2026-05-01T00:00:00.000Z',
      },
    ],
  } as unknown as GoogleIntegrationStatus;
}

beforeEach(() => {
  resetEmailLimitsForTests();
  process.env.A_E_TOKEN_ENCRYPTION_KEY = KEY;
  process.env.GOOGLE_OAUTH_CLIENT_ID = 'client-id-1234567890';
  process.env.GOOGLE_OAUTH_CLIENT_SECRET = 'client-secret-1234567890';
  process.env.GOOGLE_OAUTH_REDIRECT_URI = 'https://example.test/api/integrations/google/callback';
  profileCalls = 0;
  revokeCalls = 0;
  historyThrows = false;
  profileThrows = false;
  scope = `openid https://www.googleapis.com/auth/userinfo.email ${GMAIL_READONLY_SCOPE}`;
  subject = 'google-subject-1';
  email = 'owner@example.com';
  published = [];
  db = openDatabase(':memory:');
  runMigrations(db);
  google = createGoogleRepository({ db, now: () => NOW });
  repo = createEmailRepository({ db, now: () => NOW });
  service = createEmailIntelligenceService({
    repository: repo,
    googleRepository: google,
    jobs,
    gmail,
    oauthClientFactory: () => oauth,
    googleStatus: () => Promise.resolve(googleStatus()),
    bus,
    env: process.env,
    now: () => new Date(NOW),
  });
});

afterEach(() => {
  db.close();
});

async function connectAndComplete(): Promise<string> {
  const start = await service.connect(OWNER, email);
  const state = new URL(start.authorizationUrl).searchParams.get('state') ?? '';
  const account = await service.complete(OWNER, 'authorization-code', state);
  expect(account.status).toBe('connected');
  return account.id;
}

describe('email intelligence service', () => {
  it('connects with explicit consent and verifies Gmail before marking the account connected', async () => {
    const start = await service.connect(OWNER, email);
    expect(start.authorizationUrl).toContain('gmail.readonly');
    expect(start.scopes).toContain(GMAIL_READONLY_SCOPE);
    const state = new URL(start.authorizationUrl).searchParams.get('state') ?? '';
    const account = await service.complete(OWNER, 'authorization-code', state);
    expect(account.status).toBe('connected');
    expect(account.lastVerifiedAt).toBe(NOW);
    expect(profileCalls).toBe(1);
    expect(account.tokenCiphertext).not.toContain('access-token-value');
    expect(published).toContain('email.account.connected');
    const status = await service.status(OWNER);
    expect(status.summary.connectedAccounts).toBe(1);
    expect(status.config.configured).toBe(true);
  });

  it('does not mark an account connected when the read-only scope is missing', async () => {
    scope = 'openid https://www.googleapis.com/auth/userinfo.email';
    const start = await service.connect(OWNER, email);
    const state = new URL(start.authorizationUrl).searchParams.get('state') ?? '';
    const account = await service.complete(OWNER, 'authorization-code', state);
    expect(account.status).toBe('permission_insufficient');
    expect(account.lastVerifiedAt).toBeNull();
    expect(profileCalls).toBe(0);
  });

  it('does not mark an account connected when Gmail verification fails', async () => {
    profileThrows = true;
    const start = await service.connect(OWNER, email);
    const state = new URL(start.authorizationUrl).searchParams.get('state') ?? '';
    const account = await service.complete(OWNER, 'authorization-code', state);
    expect(account.status).toBe('error');
    expect(account.lastVerifiedAt).toBeNull();
    expect(account.lastErrorCode).toBe('permission_denied');
  });

  it('scans, classifies, deduplicates evidence and preserves dismissal', async () => {
    const accountId = await connectAndComplete();
    const first = await service.scan(OWNER, accountId, { mode: 'initial', trigger: 'manual' });
    expect(first.scan.status).toBe('completed');
    expect(first.scan.messagesScanned).toBe(messages.length);
    expect(first.scan.servicesFound).toBe(3);
    expect(first.scan.newServices).toBe(3);
    expect(first.discoveries).toHaveLength(3);
    const playstation = first.discoveries.find((entry) => entry.serviceKey === 'playstation');
    expect(playstation?.confidence).toBe('strong');
    expect(playstation?.emailCount).toBe(2);
    expect(playstation?.evidenceCategories).toEqual(
      expect.arrayContaining(['welcome_message', 'account_notification']),
    );
    const netflix = first.discoveries.find((entry) => entry.serviceKey === 'netflix');
    expect(netflix?.confidence).toBe('likely');
    expect(netflix?.emailCount).toBe(1);
    expect(first.discoveries.some((entry) => entry.serviceKey === 'spotify')).toBe(false);
    expect(
      first.discoveries.some((entry) => entry.serviceKey === 'playstation' && entry.emailCount > 2),
    ).toBe(false);

    const status = await service.status(OWNER);
    const youtube = status.groups.find((group) => group.serviceKey === 'youtube');
    expect(youtube?.integration.state).toBe('verified');

    await service.dismissDiscovery(OWNER, playstation!.id);
    const second = await service.scan(OWNER, accountId, { mode: 'incremental', trigger: 'manual' });
    expect(second.scan.status).toBe('completed');
    const dismissed = second.discoveries.find((entry) => entry.serviceKey === 'playstation');
    expect(dismissed?.discoveryStatus).toBe('dismissed');
    expect(dismissed?.emailCount).toBe(2);
    const evidence = db
      .prepare(
        'SELECT subject_hash, reason_code FROM email_discovery_evidence WHERE owner_id = ? AND discovery_id = ?',
      )
      .all(OWNER, playstation!.id) as Array<{ subject_hash: string; reason_code: string }>;
    expect(evidence).toHaveLength(2);
    expect(evidence.every((row) => row.subject_hash.length === 32)).toBe(true);
    expect(JSON.stringify(evidence)).not.toContain('Welcome to PlayStation');
  });

  it('falls back to a full scan when Gmail history is no longer available', async () => {
    const accountId = await connectAndComplete();
    await service.scan(OWNER, accountId, { mode: 'initial' });
    historyThrows = true;
    const fallback = await service.scan(OWNER, accountId, { mode: 'incremental' });
    expect(fallback.scan.status).toBe('completed');
    expect(fallback.scan.fallbackUsed).toBe(true);
    expect(fallback.scan.messagesScanned).toBe(messages.length);
  });

  it('schedules and cancels a daily scan through the existing job port', async () => {
    const accountId = await connectAndComplete();
    const account = await service.updateAccount(OWNER, accountId, {
      scanFrequency: 'daily',
      lookbackDays: 90,
      retentionDays: 30,
    });
    expect(account.scanFrequency).toBe('daily');
    expect(account.scheduleId).toBe('schedule-daily');
    const manual = await service.updateAccount(OWNER, accountId, { scanFrequency: 'manual' });
    expect(manual.scanFrequency).toBe('manual');
    expect(manual.scheduleId).toBeNull();
  });

  it('revokes and deletes derived discovery data on explicit request', async () => {
    const accountId = await connectAndComplete();
    await service.scan(OWNER, accountId, { mode: 'initial' });
    const revoked = await service.disconnectAccount(OWNER, accountId);
    expect(revoked.status).toBe('revoked');
    expect((await repo.getAccount(OWNER, accountId))?.tokenCiphertext).toBeNull();
    expect(revokeCalls).toBe(1);
    expect((await service.status(OWNER)).discoveries.length).toBeGreaterThan(0);
    await service.deleteAccount(OWNER, accountId);
    expect(await service.status(OWNER)).toMatchObject({
      summary: { accounts: 0, discoveredServices: 0 },
      discoveries: [],
    });
  });

  it('removes evidence older than the configured retention window', async () => {
    const accountId = await connectAndComplete();
    await service.scan(OWNER, accountId, { mode: 'initial' });
    await service.updateAccount(OWNER, accountId, { retentionDays: 1 });
    db.prepare('UPDATE email_discovery_evidence SET created_at = ? WHERE owner_id = ?').run(
      '2020-01-01T00:00:00.000Z',
      OWNER,
    );
    const result = await service.cleanup(OWNER);
    expect(result.removedEvidence).toBeGreaterThan(0);
    expect(result.removedDiscoveries).toBeGreaterThan(0);
  });
});
