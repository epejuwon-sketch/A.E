import { expect, test } from '@playwright/test';

import { expectNoHorizontalOverflow, signIn } from './helpers';

test('business execution gates an action, runs it, and shows verified evidence', async ({
  page,
  request,
}) => {
  const login = await request.post('/api/auth/login', {
    data: { passphrase: 'ae-test-owner-passphrase' },
  });
  expect(login.status()).toBe(201);

  const workspaceResponse = await request.post('/api/business-intelligence/workspaces', {
    data: {
      name: `Execution workspace ${test.info().project.name}`,
      businessName: 'A E Execution E2E',
      industry: 'Software',
      stage: 'early',
      currency: 'NGN',
      objectives: ['Verify every business action'],
    },
  });
  expect(workspaceResponse.status()).toBe(201);
  const { workspace } = (await workspaceResponse.json()) as { workspace: { id: string } };

  await signIn(page);
  await page.goto('/business-operations', { waitUntil: 'networkidle' });
  await expect(page.getByRole('heading', { name: 'Business execution' })).toBeVisible();
  await expectNoHorizontalOverflow(page);

  const createHeading = page.getByRole('heading', { name: 'Create the organisation' });
  if (await createHeading.isVisible()) {
    await page.getByLabel('Organisation name').fill(`A E Execution ${test.info().project.name}`);
    await page.getByLabel('Industry').fill('Software');
    await page.getByLabel('Country').fill('Nigeria');
    await page.getByLabel('Objectives, one per line').fill('Verify every business action');
    await page.getByRole('button', { name: 'Create organisation' }).click();
    await expect(page.getByText(/Storage ready/)).toBeVisible();
    await page.reload({ waitUntil: 'networkidle' });
  }

  const controls = page.locator('.ae-execution__panel').filter({ hasText: 'Execution controls' });
  await controls.getByLabel('Enable Create a business monitor').check();
  await page.getByRole('button', { name: 'Save capability controls' }).click();
  await expect(page.getByText(/Execution capabilities saved/)).toBeVisible();

  const objective = `Monitor competitor pricing ${test.info().project.name}`;
  const executionForm = page.locator('form').filter({ hasText: 'Advanced steps JSON' });
  await executionForm.getByLabel('Objective').fill(objective);
  await executionForm.getByLabel('Advanced steps JSON (optional)').fill(
    JSON.stringify([
      {
        capabilityId: 'business.monitor.create',
        input: {
          workspaceId: workspace.id,
          name: `Pricing watch ${test.info().project.name}`,
          monitorType: 'competitor_announcements',
          target: 'Primary competitor announcements page',
        },
      },
    ]),
  );
  const createResponsePromise = page.waitForResponse(
    (response) =>
      response.url().includes('/api/business-execution/executions') &&
      response.request().method() === 'POST',
  );
  await page.getByRole('button', { name: 'Create execution plan' }).click();
  const created = (await (await createResponsePromise).json()) as {
    execution: { execution: { id: string } };
  };
  const executionId = created.execution.execution.id;
  const executionItem = page.locator('.ae-execution__item').filter({ hasText: objective }).first();
  await expect(executionItem.getByText('awaiting approval')).toBeVisible();
  await expectNoHorizontalOverflow(page);

  await expect(executionItem.getByRole('heading', { name: 'Approval decisions' })).toBeVisible();
  await executionItem.getByRole('button', { name: 'Approve exact action' }).click();
  await expect(page.getByText(/Approval approved/)).toBeVisible();
  await expectNoHorizontalOverflow(page);

  await executionItem.getByRole('button', { name: 'Start execution' }).click();
  await expect(page.getByText(/Execution queued as job/)).toBeVisible();
  const tick = await request.post('/api/jobs/tick');
  expect(tick.ok()).toBe(true);

  await executionItem.getByRole('button', { name: 'Hide evidence' }).click();
  await executionItem.getByRole('button', { name: 'View steps and evidence' }).click();
  await expect(executionItem.getByRole('heading', { name: 'Verification evidence' })).toBeVisible();
  await expect(executionItem.getByText(/verified · business-intelligence/)).toBeVisible();
  const detailResponse = await page.request.get(
    `/api/business-execution/executions/${executionId}`,
  );
  expect(detailResponse.ok()).toBe(true);
  const detail = (await detailResponse.json()) as {
    execution: { execution: { status: string }; steps: Array<{ verificationStatus: string }> };
  };
  expect(detail.execution.execution.status).toBe('completed');
  expect(detail.execution.steps[0]?.verificationStatus).toBe('verified');
  await expectNoHorizontalOverflow(page);
});
