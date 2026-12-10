import { expect, test } from '@playwright/test';

import { expectNoHorizontalOverflow, signIn } from './helpers';

test('the owner VIGIL console renders honestly without horizontal overflow', async ({ page }) => {
  await signIn(page);
  await page.goto('/vigil');

  await expect(page.getByRole('heading', { name: 'VIGIL' })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Overview' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(
    page.getByText(/A single weighted number would hide missing evidence/i).first(),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Run security scan' })).toBeVisible();
  await expectNoHorizontalOverflow(page);

  await page.getByRole('tab', { name: 'Integrations' }).click();
  await expect(page.getByRole('heading', { name: 'Dependency vulnerability audit' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Run npm audit' })).toBeVisible();
  await expectNoHorizontalOverflow(page);

  await page.getByRole('tab', { name: 'Events' }).click();
  await expect(page.getByRole('heading', { name: 'Event filters' })).toBeVisible();
  await page.getByLabel('Severity').selectOption('high');
  await page.getByRole('button', { name: 'Apply filters' }).click();
  await expect(page.getByText(/Showing \d+ of \d+ matching event/)).toBeVisible();
  await expectNoHorizontalOverflow(page);

  await page.getByRole('tab', { name: 'Permissions' }).click();
  await expect(page.getByRole('heading', { name: 'Role access', exact: true })).toBeVisible();
  await expectNoHorizontalOverflow(page);

  await page.getByRole('tab', { name: 'Retention' }).click();
  await expect(page.getByRole('button', { name: 'Queue retention cleanup' })).toBeVisible();
  await expectNoHorizontalOverflow(page);

  await page.getByRole('tab', { name: 'Overview' }).click();
  await page.getByRole('button', { name: 'Run security scan' }).click();
  await expect(page.getByText(/Scan complete:/)).toBeVisible();
  await expectNoHorizontalOverflow(page);
});

test('VIGIL APIs are owner-only, same-origin and use exact incident transitions', async ({
  page,
  request,
}) => {
  const anonymous = await request.get('/api/vigil/status');
  expect(anonymous.status()).toBe(401);

  await signIn(page);
  const status = await page.request.get('/api/vigil/status');
  expect(status.status()).toBe(200);
  const dashboard = (await status.json()) as {
    posture: { overallStatus: string; score: null };
    incidents: unknown[];
    limitations: string[];
  };
  expect(dashboard.posture.score).toBeNull();
  expect(dashboard.limitations.length).toBeGreaterThan(0);

  const crossOrigin = await page.request.patch('/api/vigil/settings', {
    data: { monitoringEnabled: true },
    headers: { origin: 'https://evil.example' },
  });
  expect(crossOrigin.status()).toBe(403);

  const created = await page.request.post('/api/vigil/incidents', {
    data: {
      title: 'E2E security review',
      description: 'The owner recorded an incident to verify the governed transition path.',
      severity: 'medium',
    },
  });
  expect(created.status()).toBe(201);
  const incident = ((await created.json()) as { incident: { id: string; status: string } })
    .incident;
  expect(incident.status).toBe('detected');

  const rejected = await page.request.patch(`/api/vigil/incidents/${incident.id}`, {
    data: { status: 'false_positive' },
  });
  expect(rejected.status()).toBe(422);

  const updated = await page.request.patch(`/api/vigil/incidents/${incident.id}`, {
    data: {
      status: 'false_positive',
      falsePositiveReason: 'The owner confirmed this was a planned review.',
    },
  });
  expect(updated.status()).toBe(200);
  const detail = await page.request.get(`/api/vigil/incidents/${incident.id}`);
  expect(detail.status()).toBe(200);
  const body = (await detail.json()) as {
    incident: { status: string; timeline: Array<{ kind: string }> };
  };
  expect(body.incident.status).toBe('false_positive');
  expect(body.incident.timeline.some((entry) => entry.kind === 'updated')).toBe(true);
});
