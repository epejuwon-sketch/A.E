import { expect, test } from '@playwright/test';

import { expectNoHorizontalOverflow, signIn } from './helpers';

test('the Cloud panel is honest about missing credentials and fits the viewport', async ({
  page,
}) => {
  await signIn(page);
  await page.goto('/integrations');
  const panel = page.locator('#google-cloud');
  await expect(panel).toBeVisible();
  await expect(panel.getByRole('heading', { name: 'Google Cloud & Firebase' })).toBeVisible();
  await expect(panel).toContainText('Owner account: not connected');
  await expect(panel).toContainText('Operations service account: not configured');
  await panel.getByText('Approved mutations').click();
  await expect(panel.getByRole('button', { name: 'Queue Cloud Run deploy' })).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Queue upload' })).toBeVisible();
  await expectNoHorizontalOverflow(page);
});

test('Cloud APIs report missing credentials without inventing a connection', async ({ page }) => {
  await signIn(page);
  const status = await page.request.get('/api/cloud/status');
  expect(status.status()).toBe(200);
  const payload = (await status.json()) as {
    status: {
      account: { connected: boolean };
      serviceAccount: { configured: boolean };
      services: { verified: boolean }[];
    };
  };
  expect(payload.status.account.connected).toBe(false);
  expect(payload.status.serviceAccount.configured).toBe(false);
  expect(payload.status.services.every((service) => service.verified === false)).toBe(true);

  const projects = await page.request.get('/api/cloud/projects');
  expect(projects.status()).toBe(409);

  const job = await page.request.post('/api/cloud/jobs', {
    data: {
      operation: 'google.cloud.run.deploy',
      input: {
        projectId: 'demo-project',
        region: 'us-central1',
        serviceName: 'demo',
        image: 'us-docker.pkg.dev/demo/repo/image:tag',
      },
    },
  });
  expect([403, 409]).toContain(job.status());
});
