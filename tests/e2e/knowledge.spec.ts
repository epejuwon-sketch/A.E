import { expect, test } from '@playwright/test';

import { expectNoHorizontalOverflow, signIn, uniqueLabel } from './helpers';

test('knowledge search finds approved memory with its source and verification label', async ({
  page,
}) => {
  await signIn(page);
  const label = uniqueLabel('Knowledge release');
  const created = await page.request.post('/api/memory', {
    data: {
      category: 'project',
      categoryDetail: 'active_project',
      title: `${label} status`,
      content: `${label} has a verified rollback checklist`,
      provenance: 'E2E knowledge source',
      importance: 0.9,
    },
  });
  expect(created.status()).toBe(201);

  await page.goto('/settings');
  await page.locator('#ae-knowledge-query').fill('rollback checklist');
  await page.getByRole('button', { name: 'Search knowledge' }).click();
  const hit = page.locator('.ae-knowledge__hit').filter({ hasText: label }).first();
  await expect(hit).toBeVisible();
  await expect(hit.getByText('owner approved')).toBeVisible();
  await expect(hit.getByText('project', { exact: true })).toBeVisible();
});

test('pending proposals stay out of knowledge search until approved', async ({ page }) => {
  await signIn(page);
  const label = uniqueLabel('Pending knowledge');
  const proposed = await page.request.post('/api/memory/proposals', {
    data: {
      category: 'preference',
      content: `${label} prefers compact weekly summaries`,
      provenance: 'E2E pending proposal',
    },
  });
  expect(proposed.status()).toBe(201);
  const body = (await proposed.json()) as { memory: { id: string } };

  const hidden = await page.request.get(
    `/api/knowledge/search?q=${encodeURIComponent('compact weekly summaries')}`,
  );
  const hiddenBody = (await hidden.json()) as { hits: Array<{ excerpt: string }> };
  expect(hiddenBody.hits.some((entry) => entry.excerpt.includes(label))).toBe(false);

  const approved = await page.request.post(`/api/memory/${body.memory.id}/approve`);
  expect(approved.status()).toBe(200);
  const visible = await page.request.get(
    `/api/knowledge/search?q=${encodeURIComponent('compact weekly summaries')}`,
  );
  const visibleBody = (await visible.json()) as { hits: Array<{ excerpt: string }> };
  expect(visibleBody.hits.some((entry) => entry.excerpt.includes(label))).toBe(true);
});

test('knowledge API enforces authentication and owner-scoped source status', async ({
  request,
}) => {
  expect((await request.get('/api/knowledge/search?q=anything')).status()).toBe(401);
  const login = await request.post('/api/auth/login', {
    data: { passphrase: 'ae-test-owner-passphrase' },
  });
  expect(login.status()).toBe(201);
  const status = await request.get('/api/knowledge/sources');
  expect(status.status()).toBe(200);
  const body = (await status.json()) as {
    sources: Array<{ kind: string; count: number }>;
    drive: { state: string };
    embeddings: { operational: boolean };
  };
  expect(body.drive.state).toBe('unconfigured');
  expect(body.embeddings.operational).toBe(false);
  expect(body.sources.find((source) => source.kind === 'memory')).toBeTruthy();
});

test('knowledge search does not overflow the iPhone XR viewport', async ({ page }) => {
  test.skip((page.viewportSize()?.width ?? 1024) !== 414, 'iPhone XR baseline only');
  await signIn(page);
  await page.goto('/settings');
  await page.locator('#ae-knowledge-query').fill('rollback');
  await page.getByRole('button', { name: 'Search knowledge' }).click();
  await expectNoHorizontalOverflow(page);
});
