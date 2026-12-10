import { expect, test } from '@playwright/test';

import { expectNoHorizontalOverflow, signIn } from './helpers';

const discovery = {
  id: 'discovery-playstation',
  ownerId: 'owner',
  accountId: 'account-1',
  serviceKey: 'playstation',
  serviceName: 'PlayStation',
  category: 'gaming',
  websiteUrl: 'https://www.playstation.com',
  integrationId: null,
  discoveryStatus: 'discovered',
  confidence: 'strong',
  evidenceCategories: ['welcome_message', 'account_notification'],
  firstDiscoveredAt: '2026-05-01T10:00:00.000Z',
  lastEvidenceAt: '2026-05-03T10:00:00.000Z',
  lastEmailAt: '2026-05-03T10:00:00.000Z',
  emailCount: 2,
  evidenceSummary: '2 relevant emails: welcome message, account notification.',
  confirmedAt: null,
  dismissedAt: null,
  createdAt: '2026-05-01T10:00:00.000Z',
  updatedAt: '2026-05-03T10:00:00.000Z',
  accountEmail: 'owner@example.com',
  integration: {
    id: null,
    name: 'No direct integration',
    state: 'unavailable',
    detail: 'Account discovered. Direct integration unavailable.',
    href: 'https://www.playstation.com',
  },
};

const mockedStatus = {
  provider: {
    id: 'gmail',
    name: 'Gmail',
    implementationState: 'implemented',
    verificationMethod: 'gmail_profile',
  },
  config: {
    configured: false,
    source: 'unconfigured',
    clientId: null,
    clientIdMasked: null,
    clientSecretConfigured: false,
    clientSecretMasked: null,
    redirectUri: 'https://example.test/api/integrations/google/callback',
    status: 'unconfigured',
    verifiedAt: null,
    lastErrorCode: null,
    missing: ['GOOGLE_OAUTH_CLIENT_ID'],
    tokenEncryptionConfigured: true,
  },
  consent: {
    provider: 'gmail',
    providerName: 'Gmail',
    scopes: ['openid', 'https://www.googleapis.com/auth/gmail.readonly'],
    scopeExplanations: [
      { scope: 'openid', explanation: 'Confirm the Google account identity.' },
      {
        scope: 'https://www.googleapis.com/auth/gmail.readonly',
        explanation: 'Read Gmail message metadata for discovery.',
      },
    ],
    dataAccessed: ['Sender domain, subject and date.'],
    limitations: ['Discovery is not access.'],
  },
  accounts: [
    {
      id: 'account-1',
      provider: 'gmail',
      emailAddress: 'owner@example.com',
      displayName: 'Test Owner',
      status: 'connected',
      connected: true,
      verified: true,
      scopes: ['openid', 'https://www.googleapis.com/auth/gmail.readonly'],
      historyId: 'history-1',
      lastScanAt: '2026-05-03T10:00:00.000Z',
      lastVerifiedAt: '2026-05-03T10:00:00.000Z',
      lastErrorCode: null,
      scanFrequency: 'manual',
      lookbackDays: 365,
      retentionDays: 365,
      scheduleId: null,
      connectedAt: '2026-05-01T09:00:00.000Z',
      revokedAt: null,
    },
  ],
  scans: [
    {
      id: 'scan-1',
      ownerId: 'owner',
      accountId: 'account-1',
      status: 'completed',
      trigger: 'manual',
      mode: 'initial',
      jobId: null,
      historyIdBefore: null,
      historyIdAfter: 'history-1',
      fallbackUsed: false,
      messagesScanned: 12,
      messagesMatched: 2,
      servicesFound: 1,
      newServices: 1,
      changedServices: 0,
      errorCode: null,
      errorDetail: null,
      startedAt: '2026-05-03T10:00:00.000Z',
      completedAt: '2026-05-03T10:00:01.000Z',
      createdAt: '2026-05-03T10:00:00.000Z',
    },
  ],
  discoveries: [discovery],
  groups: [
    {
      serviceKey: 'playstation',
      serviceName: 'PlayStation',
      category: 'gaming',
      websiteUrl: 'https://www.playstation.com',
      integration: discovery.integration,
      discoveryStatus: 'discovered',
      confidence: 'strong',
      evidenceCategories: ['welcome_message', 'account_notification'],
      emailAddresses: ['owner@example.com'],
      firstDiscoveredAt: '2026-05-01T10:00:00.000Z',
      lastEmailAt: '2026-05-03T10:00:00.000Z',
      emailCount: 2,
      accounts: [discovery],
    },
  ],
  summary: {
    accounts: 1,
    connectedAccounts: 1,
    discoveredServices: 1,
    confirmedServices: 0,
    dismissedServices: 0,
    strong: 1,
    likely: 0,
    possible: 0,
  },
  settings: {
    defaultLookbackDays: 365,
    defaultRetentionDays: 365,
    maxAccounts: 5,
    scanFrequencyOptions: ['manual', 'daily', 'weekly'],
  },
  checkedAt: '2026-05-03T10:00:00.000Z',
};

test('email discovery reports honest state, renders evidence and avoids mobile overflow', async ({
  page,
  request,
}) => {
  const login = await request.post('/api/auth/login', {
    data: { passphrase: 'ae-test-owner-passphrase' },
  });
  expect(login.status()).toBe(201);

  const status = await request.get('/api/integrations/email/status');
  expect(status.status()).toBe(200);
  const statusBody = (await status.json()) as {
    status: {
      config: { configured: boolean };
      accounts: unknown[];
      discoveries: unknown[];
      summary: { discoveredServices: number };
    };
  };
  expect(statusBody.status.config.configured).toBe(false);
  expect(statusBody.status.accounts).toHaveLength(0);
  expect(statusBody.status.discoveries).toHaveLength(0);
  expect(statusBody.status.summary.discoveredServices).toBe(0);

  const crossOrigin = await request.post('/api/integrations/email/connect', {
    headers: { origin: 'https://evil.example' },
    data: {},
  });
  expect(crossOrigin.status()).toBe(403);

  await signIn(page);
  await page.goto('/settings/integrations/discovered-accounts');
  await expect(
    page.getByRole('heading', { name: 'Discovered accounts', exact: true }),
  ).toBeVisible();
  await expect(page.getByText('OAuth not configured', { exact: true })).toBeVisible();
  await expect(page.getByText(/No email account is connected/i)).toBeVisible();
  await expectNoHorizontalOverflow(page);

  await page.route('**/api/integrations/email/status', async (route) => {
    await route.fulfill({ status: 200, json: { status: mockedStatus } });
  });
  await page.reload();
  await expect(page.getByRole('heading', { name: 'PlayStation', exact: true })).toBeVisible();
  await expect(page.getByText(/We found that owner@example.com may be associated/i)).toBeVisible();
  await expect(
    page.getByText('Discovery does not mean A E can access your PlayStation account.'),
  ).toBeVisible();
  await expect(
    page.getByText(/Account discovered\. Direct integration unavailable\./),
  ).toBeVisible();
  await expectNoHorizontalOverflow(page);

  await page.getByLabel('Search discoveries').fill('Netflix');
  await expect(page.getByText('No discoveries match these filters.')).toBeVisible();
  await page.getByLabel('Search discoveries').fill('PlayStation');
  await expect(page.getByRole('heading', { name: 'PlayStation', exact: true })).toBeVisible();
  await expectNoHorizontalOverflow(page);
});
