import { expect, test } from '@playwright/test';

import { expectNoHorizontalOverflow } from './helpers';

const OWNER_EMAIL = 'owner@e2e.test';
const OWNER_USERNAME = 'e2e-owner';
const OWNER_PASSWORD = 'e2e owner password with length';
const BOOTSTRAP_TOKEN = 'e2e-owner-bootstrap-token-with-32-characters';

test.describe.serial('owner account and Google hub', () => {
  test('exposes a non-sensitive setup status and enrolls the owner', async ({ request }) => {
    const status = await request.get('/api/setup/status');
    expect(status.status()).toBe(200);
    const body = (await status.json()) as Record<string, unknown>;
    expect(body).toMatchObject({
      bootstrapTokenConfigured: true,
      identityConfigured: true,
    });
    expect(body).not.toHaveProperty('emailPrefill');
    expect(body).not.toHaveProperty('usernamePrefill');

    if (body.enrollmentRequired) {
      const invalid = await request.post('/api/setup/owner', {
        data: { token: 'x'.repeat(BOOTSTRAP_TOKEN.length), password: OWNER_PASSWORD },
      });
      expect(invalid.status()).toBe(403);

      const enrolled = await request.post('/api/setup/owner', {
        data: {
          token: BOOTSTRAP_TOKEN,
          password: OWNER_PASSWORD,
          username: OWNER_USERNAME,
          email: OWNER_EMAIL,
          displayName: 'E2E Owner',
        },
      });
      expect(enrolled.status()).toBe(201);
      const payload = (await enrolled.json()) as { profile?: Record<string, unknown> };
      expect(payload.profile).toMatchObject({ status: 'active', hasPassword: true });
      expect(JSON.stringify(payload)).not.toContain('passwordHash');
    } else {
      const login = await request.post('/api/auth/login', {
        data: { identifier: OWNER_EMAIL, password: OWNER_PASSWORD },
      });
      expect(login.status()).toBe(201);
    }

    const session = await request.get('/api/session');
    await expect(session.json()).resolves.toMatchObject({
      authenticated: true,
      role: 'member',
    });
  });

  test('signs in with the owner account and opens the owner settings surface', async ({ page }) => {
    await page.goto('/chat');
    await page.getByLabel('Email or username').fill(OWNER_EMAIL);
    await page.getByLabel('Password', { exact: true }).fill(OWNER_PASSWORD);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(page.getByLabel('Message A E')).toBeVisible();

    await page.goto('/settings');
    await expect(page.getByRole('heading', { name: 'Owner account', exact: true })).toBeVisible();
    await expect(page.getByText(`@${OWNER_USERNAME}`, { exact: false })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Active sessions' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Account activity' })).toBeVisible();
  });

  test('owner and Google surfaces fit the active viewport', async ({ page }) => {
    const login = await page.request.post('/api/auth/login', {
      data: { identifier: OWNER_EMAIL, password: OWNER_PASSWORD },
    });
    expect(login.status()).toBe(201);

    for (const route of ['/settings', '/integrations', '/setup']) {
      await page.goto(route);
      await expectNoHorizontalOverflow(page);
    }

    await expect(page.getByRole('heading', { name: 'Owner setup' })).toBeVisible();

    await page.goto('/integrations');
    await expect(
      page.locator('#workspace').getByRole('heading', { name: 'Google Workspace' }),
    ).toBeVisible();
    await expect(page.getByRole('button', { name: 'Verify APIs' })).toBeVisible();
    await expect(
      page.locator('#personal').getByRole('heading', { name: 'Gmail, Calendar, Tasks & Contacts' }),
    ).toBeVisible();
    await expect(page.getByRole('button', { name: 'Verify personal services' })).toBeVisible();
    await expectNoHorizontalOverflow(page);
  });

  test('reports personal workflow readiness without inventing a connection', async ({
    request,
  }) => {
    const login = await request.post('/api/auth/login', {
      data: { identifier: OWNER_EMAIL, password: OWNER_PASSWORD },
    });
    expect(login.status()).toBe(201);

    const status = await request.get('/api/personal/status');
    expect(status.status()).toBe(200);
    const body = (await status.json()) as {
      status: {
        account: { connected: boolean };
        services: Array<{
          id: string;
          runtimeAvailability: string;
          verified: boolean;
          missingScopes: string[];
        }>;
        readyOperations: unknown[];
      };
    };
    expect(body.status.account.connected).toBe(false);
    expect(body.status.services.map((service) => service.id)).toEqual([
      'gmail',
      'google-calendar',
      'google-tasks',
      'google-contacts',
    ]);
    for (const service of body.status.services) {
      expect(service.verified).toBe(false);
      expect(service.runtimeAvailability).toBe('blocked');
      expect(service.missingScopes.length).toBeGreaterThan(0);
    }
    expect(body.status.readyOperations).toEqual([]);

    const search = await request.get('/api/personal/gmail/search?query=is%3Aunread');
    expect(search.status()).toBe(409);
    const job = await request.post('/api/personal/jobs', {
      headers: { origin: 'http://127.0.0.1:3000' },
      data: {
        operation: 'google.gmail.search',
        input: { query: 'is:unread' },
      },
    });
    expect(job.status()).toBe(409);
  });

  test('reports Workspace readiness without inventing a connection', async ({ request }) => {
    const login = await request.post('/api/auth/login', {
      data: { identifier: OWNER_EMAIL, password: OWNER_PASSWORD },
    });
    expect(login.status()).toBe(201);

    const status = await request.get('/api/workspace/status');
    expect(status.status()).toBe(200);
    const body = (await status.json()) as {
      status: {
        account: { connected: boolean };
        services: Array<{
          id: string;
          runtimeAvailability: string;
          verified: boolean;
          missingScopes: string[];
        }>;
        legacyDrive: { present: boolean };
      };
    };
    expect(body.status.account.connected).toBe(false);
    expect(body.status.services.map((service) => service.id)).toEqual([
      'google-drive',
      'google-docs',
      'google-sheets',
      'google-slides',
      'google-forms',
    ]);
    for (const service of body.status.services) {
      expect(service.verified).toBe(false);
      expect(service.runtimeAvailability).toBe('blocked');
      expect(service.missingScopes.length).toBeGreaterThan(0);
    }
    expect(body.status.legacyDrive.present).toBe(false);

    const drive = await request.get('/api/workspace/drive/files');
    expect(drive.status()).toBe(409);
    const write = await request.post('/api/workspace/jobs', {
      headers: { origin: 'http://127.0.0.1:3000' },
      data: {
        operation: 'google.docs.create',
        input: { title: 'Should not be created' },
      },
    });
    expect(write.status()).toBe(409);
  });

  test('reports the Google catalogue honestly and never returns the client secret', async ({
    request,
    baseURL,
  }) => {
    const login = await request.post('/api/auth/login', {
      data: { identifier: OWNER_EMAIL, password: OWNER_PASSWORD },
    });
    expect(login.status()).toBe(201);

    const initial = await request.get('/api/integrations/google/status');
    expect(initial.status()).toBe(200);
    const initialBody = (await initial.json()) as {
      status: {
        config: Record<string, unknown>;
        services: Array<Record<string, unknown>>;
      };
    };
    expect(initialBody.status.services.length).toBeGreaterThanOrEqual(20);
    expect(initialBody.status.config.configured).toBe(false);
    expect(initialBody.status.config.clientSecret).toBeUndefined();

    const drive = initialBody.status.services.find((service) => service.id === 'google-drive');
    const maps = initialBody.status.services.find((service) => service.id === 'google-maps');
    expect(drive).toMatchObject({
      implementationState: 'implemented',
      connectionState: 'not_connected',
    });
    expect(maps).toMatchObject({
      implementationState: 'implemented',
      connectionState: 'not_connected',
    });

    const rejected = await request.put('/api/integrations/google/config', {
      data: {
        clientId: 'e2e-client-id.apps.googleusercontent.com',
        clientSecret: 'e2e-client-secret-value',
        redirectUri: `${baseURL}/api/integrations/google/callback`,
      },
    });
    const rejectedText = await rejected.text();
    expect(rejected.status(), rejectedText).toBe(422);
    expect(rejectedText).toContain('HTTPS');
    expect(rejectedText).not.toContain('e2e-client-secret-value');

    const unchanged = await request.get('/api/integrations/google/status');
    const unchangedBody = (await unchanged.json()) as {
      status: { config: { configured: boolean } };
    };
    expect(unchangedBody.status.config.configured).toBe(false);
  });
});
