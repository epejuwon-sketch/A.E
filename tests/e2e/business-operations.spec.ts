import { expect, test } from '@playwright/test';

import { expectNoHorizontalOverflow, signIn } from './helpers';

test('business operations stays owner-scoped and records real operational state', async ({
  page,
  request,
}) => {
  const login = await request.post('/api/auth/login', {
    data: { passphrase: 'ae-test-owner-passphrase' },
  });
  expect(login.status()).toBe(201);

  const crossOrigin = await request.post('/api/business-operations/organisations', {
    headers: { origin: 'https://evil.example' },
    data: { name: 'Blocked organisation' },
  });
  expect(crossOrigin.status()).toBe(403);

  await signIn(page);
  await page.goto('/business-operations', { waitUntil: 'networkidle' });
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expectNoHorizontalOverflow(page);

  const createHeading = page.getByRole('heading', { name: 'Create the organisation' });
  if (await createHeading.isVisible()) {
    await page.getByLabel('Organisation name').fill(`A E Operations ${test.info().project.name}`);
    await page.getByLabel('Industry').fill('Software');
    await page.getByLabel('Country').fill('Nigeria');
    await page.getByLabel('Objectives, one per line').fill('Run a reliable operation');
    await page.getByRole('button', { name: 'Create organisation' }).click();
    await expect(page.getByText(/Storage ready/)).toBeVisible();
  }
  await expectNoHorizontalOverflow(page);

  await page.getByRole('button', { name: 'Departments' }).click();
  await page.getByLabel('Department name').fill(`Operations ${test.info().project.name}`);
  await page.getByLabel('Template').selectOption('operations');
  await page.getByRole('button', { name: 'Add department' }).click();
  await expect(
    page
      .locator('.ae-operations__row strong', { hasText: `Operations ${test.info().project.name}` })
      .first(),
  ).toBeVisible();
  await expectNoHorizontalOverflow(page);

  await page.getByRole('button', { name: 'Projects' }).click();
  await page.getByLabel('Project name').fill(`Launch ${test.info().project.name}`);
  const projectForm = page.locator('form').filter({ hasText: 'Tasks, one per line' });
  await projectForm.getByLabel('Objective').fill('Prepare the first operational launch.');
  await page
    .getByLabel(/Tasks, one per line/)
    .fill('Draft launch checklist\nReview supplier contract | 2026-12-20 | approval');
  await page.getByRole('button', { name: 'Create project' }).click();
  await expect(page.getByText(`Launch ${test.info().project.name}`).first()).toBeVisible();
  await page.getByRole('button', { name: 'Complete' }).first().click();
  await expect(page.getByText(/completion was recorded/i)).toBeVisible();
  await expectNoHorizontalOverflow(page);

  await page.getByRole('button', { name: 'Finance' }).click();
  await page.getByLabel('Budget name').fill(`Operating budget ${test.info().project.name}`);
  await page.locator('input[name="periodStart"]').fill('2026-12-01');
  await page.locator('input[name="periodEnd"]').fill('2026-12-31');
  await page
    .locator('form')
    .filter({ hasText: 'Budget name' })
    .locator('textarea[name="lines"]')
    .fill('Software | 50000');
  await page.getByRole('button', { name: 'Save budget' }).click();
  await expect(page.getByText(/Budget saved as a draft/i)).toBeVisible();
  await expectNoHorizontalOverflow(page);

  await page.getByRole('button', { name: 'Performance' }).click();
  await page.getByLabel('KPI name').fill(`Recorded revenue ${test.info().project.name}`);
  await page.getByLabel('Metric').selectOption('revenue_recorded');
  await page.getByRole('button', { name: 'Define KPI' }).click();
  await expect(page.getByText(/No revenue records exist in this period/i).first()).toBeVisible();
  await expect(page.getByText('Unavailable').first()).toBeVisible();
  await expectNoHorizontalOverflow(page);
});
