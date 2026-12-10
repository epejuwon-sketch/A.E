import { expect, test } from '@playwright/test';

import { expectNoHorizontalOverflow, signIn, uniqueLabel } from './helpers';

test('a Studio project creates, edits, saves and reloads without overflow', async ({ page }) => {
  await signIn(page);
  const name = uniqueLabel('Studio check');

  const created = await page.request.post('/api/studio/projects', {
    data: {
      name,
      description: 'A private visual check.',
      brief: 'Use restrained silver light. Do not claim an endorsement.',
    },
  });
  expect(created.status()).toBe(201);
  const { project } = (await created.json()) as { project: { id: string } };

  await page.goto(`/studio/${project.id}`, { waitUntil: 'networkidle' });
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Compositions' })).toBeVisible();
  await expectNoHorizontalOverflow(page);

  const create = page.locator('.ae-studio-workspace__create');
  if (await create.isVisible()) {
    await create.getByLabel('Name').fill('Primary visual');
    await create.getByRole('button', { name: 'Create composition' }).click();
  }

  await expect(page.getByRole('application', { name: /Composition canvas/ })).toBeVisible();
  await expect(page.getByRole('tab', { name: /Primary visual/ })).toBeVisible();
  await expectNoHorizontalOverflow(page);

  await page.getByRole('button', { name: 'Add text' }).click();
  await expect(page.getByRole('button', { name: 'Save version' })).toBeEnabled();
  await page.getByRole('button', { name: 'Save version' }).click();
  await expect(page.getByText('Version 2 saved.')).toBeVisible();
  await expectNoHorizontalOverflow(page);

  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.getByRole('tab', { name: /Primary visual/ })).toContainText('v2');
  await expect(page.getByLabel('Composition name')).toHaveValue('Primary visual');
  await expectNoHorizontalOverflow(page);
});

test('the Studio library exposes project, brand kit and media sections', async ({ page }) => {
  await signIn(page);
  await page.goto('/studio', { waitUntil: 'networkidle' });
  await expect(page.getByRole('heading', { level: 1, name: 'Creative Studio' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'New Studio project' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Brand kits' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Recent media' })).toBeVisible();
  await expectNoHorizontalOverflow(page);
});

test('the browser renders, uploads and records a verified composition export', async ({ page }) => {
  test.skip(
    (page.viewportSize()?.width ?? 0) < 1000,
    'export rendering is verified once on desktop; responsive routes cover smaller viewports',
  );
  await signIn(page);
  const name = uniqueLabel('Studio export');
  const created = await page.request.post('/api/studio/projects', { data: { name } });
  expect(created.status()).toBe(201);
  const { project } = (await created.json()) as { project: { id: string } };

  const compositionResponse = await page.request.post(
    `/api/studio/projects/${project.id}/compositions`,
    {
      data: {
        name: 'Export check',
        document: {
          version: 1,
          canvas: { width: 1080, height: 1080, background: '#0b0b0e' },
          elements: [
            {
              id: crypto.randomUUID(),
              type: 'text',
              text: 'A silver horizon',
              x: 80,
              y: 760,
              width: 920,
              height: 180,
              opacity: 1,
              fontFamily: 'orbitron',
              fontSize: 64,
              fontWeight: 600,
              color: '#f1f2f4',
              backgroundColor: null,
              align: 'left',
              lineHeight: 1.1,
              letterSpacing: 0,
            },
          ],
        },
      },
    },
  );
  expect(compositionResponse.status()).toBe(201);

  await page.goto(`/studio/${project.id}`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Export composition' }).click();
  await expect(page.getByText(/Export verified and recorded:/)).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('link', { name: /PNG · 1080×1080/ })).toBeVisible();
  await expectNoHorizontalOverflow(page);

  const detail = await page.request.get(`/api/studio/projects/${project.id}`);
  expect(detail.status()).toBe(200);
  const body = (await detail.json()) as {
    project: { exports: Array<{ format: string; width: number; height: number }> };
  };
  expect(body.project.exports).toHaveLength(1);
  expect(body.project.exports[0]).toMatchObject({ format: 'png', width: 1080, height: 1080 });
});
