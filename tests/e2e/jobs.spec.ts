import { expect, test } from '@playwright/test';

import { expectNoHorizontalOverflow, signIn, uniqueLabel } from './helpers';

test.describe.serial('durable jobs, schedules and notifications', () => {
  test('requires an owner session and rejects cross-origin job writes', async ({ request }) => {
    const anonymous = await request.get('/api/jobs');
    expect(anonymous.status()).toBe(401);
    const anonymousNotifications = await request.get('/api/notifications');
    expect(anonymousNotifications.status()).toBe(401);

    const login = await request.post('/api/auth/login', {
      data: { passphrase: 'ae-test-owner-passphrase' },
    });
    expect(login.status()).toBe(201);
    const crossOrigin = await request.post('/api/jobs', {
      data: { jobType: 'reminder.deliver', payload: { message: 'cross origin' } },
      headers: { origin: 'https://evil.example' },
    });
    expect(crossOrigin.status()).toBe(403);
  });

  test('creates a real reminder job, runs a tick and shows the notification', async ({ page }) => {
    await signIn(page);
    const message = uniqueLabel('E2E durable reminder');
    const created = await page.request.post('/api/jobs', {
      data: {
        jobType: 'reminder.deliver',
        payload: { message },
        title: message,
      },
    });
    expect(created.status()).toBe(201);
    const body = (await created.json()) as { job: { id: string; status: string } };
    expect(body.job.status).toBe('queued');

    await page.goto('/jobs');
    await expect(page.getByRole('heading', { name: 'Job Centre' })).toBeVisible();
    await expect(page.getByText(message, { exact: false })).toBeVisible();
    await page.getByRole('button', { name: 'Run tick now' }).click();
    await expect(page.getByText(/Tick completed/)).toBeVisible();
    await expect(page.getByText('Completed', { exact: true }).first()).toBeVisible();

    await page.getByRole('tab', { name: /Notifications/ }).click();
    await expect(page.getByText(`Reminder: A E reminder`, { exact: false }).first()).toBeVisible();
    await expect(page.getByText(message, { exact: false }).first()).toBeVisible();
  });

  test('interprets a schedule and requires explicit confirmation before saving', async ({
    page,
  }) => {
    await signIn(page);
    await page.goto('/jobs');
    await page.getByRole('tab', { name: 'Schedules' }).click();
    await page
      .getByLabel('Schedule description')
      .fill('Remind me every Monday at 09:00 to review CARAVAN');
    await page.getByRole('button', { name: 'Interpret', exact: true }).click();
    await expect(page.getByText(/every monday at 09:00/i)).toBeVisible();
    await page.getByRole('button', { name: 'Confirm and create schedule' }).click();
    await expect(
      page.getByText('Schedule saved. Its next execution is shown below.'),
    ).toBeVisible();
    await expect(
      page.getByRole('heading', { name: 'Reminder: review CARAVAN' }).first(),
    ).toBeVisible();
  });

  test('job and notification surfaces fit every configured viewport', async ({ page }) => {
    await signIn(page);
    for (const route of ['/jobs', '/jobs#schedules', '/jobs#notifications']) {
      await page.goto(route);
      await expect(page.getByRole('heading', { name: 'Job Centre' })).toBeVisible();
      await expectNoHorizontalOverflow(page);
    }
  });

  test('does not claim an unconfigured browser or email channel is live', async ({ page }) => {
    await signIn(page);
    await page.goto('/jobs#notifications');
    await expect(page.getByText(/No email notification provider is configured/i)).toBeVisible();
    await expect(page.getByText(/Browser notifications are disabled/i)).toBeVisible();
  });
});
