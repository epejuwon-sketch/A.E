import { expect, test } from '@playwright/test';

import { expectNoHorizontalOverflow, signIn } from './helpers';

test('business intelligence works on the active viewport with honest research state', async ({
  page,
  request,
}) => {
  const login = await request.post('/api/auth/login', {
    data: { passphrase: 'ae-test-owner-passphrase' },
  });
  expect(login.status()).toBe(201);

  const crossOrigin = await request.post('/api/business-intelligence/workspaces', {
    headers: { origin: 'https://evil.example' },
    data: { name: 'Blocked', businessName: 'Blocked' },
  });
  expect(crossOrigin.status()).toBe(403);

  await signIn(page);
  await page.goto('/business-intelligence', { waitUntil: 'networkidle' });
  await expect(
    page.getByRole('heading', { level: 1, name: 'Business Intelligence' }),
  ).toBeVisible();
  await expect(page.getByText(/Research (available|not verified)/)).toBeVisible();
  await expectNoHorizontalOverflow(page);

  const workspaceName = page.getByLabel('Workspace name');
  if (!(await workspaceName.isVisible())) {
    await page.getByText('Add workspace', { exact: true }).click();
  }
  await workspaceName.fill(`Main business ${test.info().project.name}`);
  await page.getByLabel('Business name').fill('A E Labs');
  await page.getByLabel('Industry').first().fill('Financial technology');
  await page.getByLabel('Primary geography').fill('Nigeria');
  await page.getByRole('button', { name: 'Create workspace' }).click();
  await expect(page.getByRole('tab', { name: 'Overview' })).toBeVisible();
  await expectNoHorizontalOverflow(page);

  await page.getByRole('tab', { name: 'Competitors' }).click();
  await page.getByLabel('Competitor name').fill('Example Pay');
  await page.getByLabel('Public positioning').fill('Affordable payments for small merchants.');
  await page.getByLabel('Public pricing summary').fill('1.5% per transaction.');
  await page.getByRole('button', { name: 'Save competitor' }).click();
  await expect(page.getByRole('heading', { name: 'Example Pay' })).toBeVisible();
  await expectNoHorizontalOverflow(page);

  await page.getByRole('tab', { name: 'Opportunities' }).click();
  await page.getByLabel('Opportunity', { exact: true }).fill('Merchant reconciliation');
  await page
    .getByLabel('Description', { exact: true })
    .fill('Small merchants need faster reconciliation.');
  await page
    .getByLabel('Validation experiment')
    .fill('Interview ten merchants and measure reconciliation time.');
  await page.getByRole('button', { name: 'Save opportunity' }).click();
  await expect(page.getByRole('heading', { name: 'Merchant reconciliation' })).toBeVisible();
  await expect(page.getByText(/validation priority/i).first()).toBeVisible();
  await expectNoHorizontalOverflow(page);

  await page.getByRole('tab', { name: 'Reports' }).click();
  await page.getByRole('button', { name: 'Generate report' }).click();
  await expect(page.locator('.ae-business__report')).toContainText('Executive summary');
  await expect(page.locator('.ae-business__report')).toContainText('Unknowns and limitations');
  await expectNoHorizontalOverflow(page);

  if ((page.viewportSize()?.width ?? 1024) < 768) {
    const tab = page.getByRole('tab', { name: 'Overview' });
    const box = await tab.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.height).toBeGreaterThanOrEqual(44);
  }
});
