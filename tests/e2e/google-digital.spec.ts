import { expect, test } from '@playwright/test';

import { expectNoHorizontalOverflow, signIn } from './helpers';

test('the digital intelligence panel is honest and fits the viewport', async ({ page }) => {
  await signIn(page);
  await page.goto('/integrations');
  const panel = page.locator('#digital-youtube');
  await expect(panel).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Google digital operations' })).toBeVisible();
  await expect(panel).toContainText('YouTube');
  await expect(page.locator('#digital-analytics')).toContainText('Google Analytics 4');
  await expect(page.locator('#digital-search-console')).toContainText('Google Search Console');
  await expect(page.locator('#digital-ads')).toContainText('Google Ads');
  await expect(page.locator('#digital-maps')).toContainText('Google Maps');
  await expect(page.getByRole('button', { name: 'Verify provider' }).first()).toBeVisible();
  await expectNoHorizontalOverflow(page);
});

test('digital APIs report missing credentials without inventing a connection', async ({ page }) => {
  await signIn(page);
  const status = await page.request.get('/api/digital/status');
  expect(status.status()).toBe(200);
  const payload = (await status.json()) as {
    status: {
      account: { connected: boolean };
      credentials: {
        adsDeveloperToken: { configured: boolean };
        mapsApiKey: { configured: boolean };
      };
      providers: { verified: boolean; readyOperations?: unknown[] }[];
    };
  };
  expect(payload.status.account.connected).toBe(false);
  expect(payload.status.credentials.adsDeveloperToken.configured).toBe(false);
  expect(payload.status.providers.every((provider) => provider.verified === false)).toBe(true);

  const reads = await page.request.post('/api/digital/read', {
    data: { operation: 'google.youtube.channels.list', input: {} },
  });
  expect(reads.status()).toBe(409);

  const job = await page.request.post('/api/digital/jobs', {
    data: { operation: 'google.maps.places.search', input: { query: 'Lagos' } },
  });
  expect([403, 409]).toContain(job.status());
});
