import { expect, test } from '@playwright/test';

import { expectNoHorizontalOverflow, signIn, uniqueLabel } from './helpers';

test('memory can be created, corrected, searched and deleted from Settings', async ({ page }) => {
  await signIn(page);
  await page.goto('/settings');
  await expect(page.getByRole('heading', { name: 'Memory', exact: true })).toBeVisible();

  const label = uniqueLabel('Memory preference');
  await page.locator('#ae-memory-new').fill(`${label}: prefers compact answers`);
  await page.locator('#ae-memory-new-category').selectOption('preference');
  await page.getByRole('button', { name: 'Add memory' }).click();
  await expect(page.getByText(`${label}: prefers compact answers`)).toBeVisible();
  await expect(page.getByText('Memory saved.')).toBeVisible();

  await page.locator('#ae-memory-search').fill(label);
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  const item = page.locator('.ae-memory__item').filter({ hasText: label }).first();
  await expect(item).toBeVisible();

  await item.getByRole('button', { name: 'Correct' }).click();
  const editor = page.locator('.ae-memory__item').filter({ hasText: label }).first();
  await editor.locator('textarea').fill(`${label}: prefers very compact answers`);
  await editor.locator('input').fill('Owner refined the preference');
  await editor.getByRole('button', { name: 'Save correction' }).click();
  await expect(page.getByText(`${label}: prefers very compact answers`)).toBeVisible();

  const corrected = page.locator('.ae-memory__item').filter({ hasText: label }).first();
  await corrected.getByRole('button', { name: 'Delete', exact: true }).click();
  await corrected.getByRole('button', { name: 'Confirm delete' }).click();
  await expect(page.getByText(`${label}: prefers very compact answers`)).toHaveCount(0);
});

test('Drive reports an honest unconfigured state and no fake connect control', async ({ page }) => {
  await signIn(page);
  await page.goto('/settings');
  await expect(
    page.getByRole('heading', { name: 'Google Drive (legacy connection)', exact: true }),
  ).toBeVisible();
  await expect(page.getByText(/Google Drive OAuth is not configured/)).toBeVisible();
  await expect(page.getByRole('link', { name: 'Connect Google Drive' })).toHaveCount(0);
  await expect(page.getByText(/Missing server configuration/)).toBeVisible();
  await expectNoHorizontalOverflow(page);
});

test('memory settings do not overflow the iPhone XR viewport', async ({ page }) => {
  test.skip((page.viewportSize()?.width ?? 1024) !== 414, 'iPhone XR baseline only');
  await signIn(page);
  await page.goto('/settings');
  await expect(page.getByRole('heading', { name: 'Memory', exact: true })).toBeVisible();
  await expectNoHorizontalOverflow(page);
});

test('memory and document APIs enforce sessions, origin and owner-scoped lifecycle', async ({
  request,
}) => {
  expect((await request.get('/api/memory')).status()).toBe(401);

  const login = await request.post('/api/auth/login', {
    data: { passphrase: 'ae-test-owner-passphrase' },
  });
  expect(login.status()).toBe(201);

  const crossOrigin = await request.post('/api/memory', {
    headers: { origin: 'https://evil.example' },
    data: { category: 'reference', content: 'Cross-origin memory' },
  });
  expect(crossOrigin.status()).toBe(403);

  const invalid = await request.post('/api/memory', {
    data: { category: 'reference', content: '' },
  });
  expect(invalid.status()).toBe(422);

  const label = uniqueLabel('API memory');
  const created = await request.post('/api/memory', {
    data: { category: 'project', content: `${label} original`, provenance: 'E2E API' },
  });
  expect(created.status()).toBe(201);
  const { memory } = (await created.json()) as { memory: { id: string } };
  expect((await request.get(`/api/memory/${memory.id}`)).status()).toBe(200);

  const corrected = await request.patch(`/api/memory/${memory.id}`, {
    data: { content: `${label} corrected`, reason: 'E2E correction' },
  });
  expect(corrected.status()).toBe(200);

  const superseded = await request.post(`/api/memory/${memory.id}/supersede`, {
    data: { category: 'project', content: `${label} replacement`, reason: 'E2E supersede' },
  });
  expect(superseded.status()).toBe(200);

  expect((await request.delete(`/api/memory/${memory.id}`)).status()).toBe(200);
  expect((await request.get(`/api/memory/${memory.id}`)).status()).toBe(404);

  const document = await request.post('/api/documents', {
    data: {
      name: `${label}.txt`,
      mimeType: 'text/plain',
      content: `${label} local document about a rollback plan.`,
    },
  });
  expect(document.status()).toBe(201);
  const documentBody = (await document.json()) as { document: { id: string } };
  expect((await request.delete(`/api/documents/${documentBody.document.id}`)).status()).toBe(200);
  expect((await request.delete(`/api/documents/${documentBody.document.id}`)).status()).toBe(404);

  const drive = await request.get('/api/integrations/google-drive/status');
  expect(drive.status()).toBe(200);
  const driveBody = (await drive.json()) as { status: { state: string; connected: boolean } };
  expect(driveBody.status).toMatchObject({ state: 'unconfigured', connected: false });
});

test('a local text document can be indexed and its index deleted without touching a source', async ({
  page,
}) => {
  await signIn(page);
  await page.goto('/settings');
  const label = uniqueLabel('Local document');
  await page.getByLabel('Index a text file').setInputFiles({
    name: `${label}.txt`,
    mimeType: 'text/plain',
    buffer: Buffer.from(`${label} contains a rollback checklist.`),
  });
  await expect(page.getByText(`${label}.txt`)).toBeVisible();
  await expect(page.getByText(/indexed locally/i)).toBeVisible();

  page.on('dialog', (dialog) => void dialog.accept());
  await page
    .locator('.ae-row')
    .filter({ hasText: label })
    .getByRole('button', { name: 'Delete local index' })
    .click();
  await expect(page.getByText(/original document was not deleted/i)).toBeVisible();
  await expect(page.getByText(`${label}.txt`)).toHaveCount(0);
});
