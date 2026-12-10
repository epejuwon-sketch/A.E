import { expect, test } from '@playwright/test';

import { signIn } from './helpers';

test('intelligence status is reported honestly without a configured key', async ({ page }) => {
  const unauthenticated = await page.request.get('/api/intelligence/status');
  expect(unauthenticated.status()).toBe(401);

  await signIn(page);

  const statusResponse = await page.request.get('/api/intelligence/status');
  expect(statusResponse.status()).toBe(200);
  const statusBody = (await statusResponse.json()) as {
    status: {
      id: string;
      state: string;
      verified: boolean;
      usable: boolean;
      model: string;
      detail: string;
    };
  };
  expect(statusBody.status).toMatchObject({
    id: 'gemini',
    state: 'unconfigured',
    verified: false,
    usable: false,
    model: 'gemini-3.8-flash',
  });
  expect(statusBody.status.detail).toContain('GEMINI_API_KEY');

  const verification = await page.request.post('/api/intelligence/verify');
  expect(verification.status()).toBe(200);
  const verificationBody = (await verification.json()) as {
    status: { state: string; verified: boolean; usable: boolean };
    error?: { code: string };
  };
  expect(verificationBody.status).toMatchObject({
    state: 'unconfigured',
    verified: false,
    usable: false,
  });
  expect(verificationBody.error?.code).toBe('unconfigured');

  const capabilitiesResponse = await page.request.get('/api/capabilities');
  expect(capabilitiesResponse.status()).toBe(200);
  const capabilitiesBody = (await capabilitiesResponse.json()) as {
    capabilities: Array<{ id: string; status: string; runnable: boolean }>;
  };
  const streaming = capabilitiesBody.capabilities.find(
    (capability) => capability.id === 'streaming_replies',
  );
  expect(streaming).toMatchObject({ status: 'unavailable', runnable: false });
  const persistence = capabilitiesBody.capabilities.find(
    (capability) => capability.id === 'conversation_persistence',
  );
  expect(persistence?.runnable).toBe(true);

  await page.goto('/settings');
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();
  await expect(
    page
      .locator('section[aria-labelledby="settings-intelligence"]')
      .getByText('Not configured', { exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Verify connection' })).toBeDisabled();
  await expect(page.getByText(/Only provider configured/i)).toBeVisible();
  await expect(page.getByText(/GEMINI_API_KEY is missing/i)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Capabilities' })).toBeVisible();
  await expect(page.getByText('Streaming assistant replies')).toBeVisible();
});
