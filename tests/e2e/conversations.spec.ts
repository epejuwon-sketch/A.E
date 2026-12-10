import { expect, test } from '@playwright/test';

import { expectNoHorizontalOverflow, signIn, uniqueLabel } from './helpers';

test('conversation management works and chat stays honest without Gemini', async ({ page }) => {
  const title = uniqueLabel('E2E conversation');
  await signIn(page);

  const created = await page.request.post('/api/conversations', { data: { title } });
  expect(created.status()).toBe(201);
  const { conversation } = (await created.json()) as { conversation: { id: string } };

  await page.goto(`/chat/${conversation.id}`);
  await expect(page.getByRole('heading', { name: title })).toBeVisible();
  await expect(page.getByText('Nothing here yet')).toBeVisible();
  await expect(page.getByLabel('Message A E')).toBeDisabled();
  await expect(page.getByText(/Assistant replies require a verified connection/i)).toBeVisible();
  await expectNoHorizontalOverflow(page);

  await page.getByRole('button', { name: 'Rename conversation' }).click();
  const renamed = uniqueLabel('Renamed conversation');
  await page.getByLabel('Conversation title').fill(renamed);
  await page.getByRole('button', { name: 'Save title' }).click();
  await expect(page.getByRole('heading', { name: renamed })).toBeVisible();

  await page.getByRole('button', { name: 'Save conversation' }).click();
  await expect(page.getByRole('button', { name: 'Unsave conversation' })).toBeVisible();

  await page.goto('/history');
  const row = page.locator('li', { hasText: renamed }).first();
  await expect(row).toBeVisible();
  await expect(row.getByText('Saved')).toBeVisible();
  await expectNoHorizontalOverflow(page);

  await row.getByRole('link', { name: renamed }).click();
  await expect(page.getByRole('heading', { name: renamed })).toBeVisible();

  await page.getByRole('button', { name: 'Delete conversation' }).click();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page).toHaveURL(/\/history$/);
  await expect(page.getByText(renamed)).toHaveCount(0);
});

test('the conversation API enforces ownership, validation and honest provider gating', async ({
  request,
}) => {
  const login = await request.post('/api/auth/login', {
    data: { passphrase: 'ae-test-owner-passphrase' },
  });
  expect(login.status()).toBe(201);

  const created = await request.post('/api/conversations', {
    data: { title: 'Durable API conversation' },
  });
  expect(created.status()).toBe(201);
  const { conversation } = (await created.json()) as { conversation: { id: string } };

  const gated = await request.post(`/api/conversations/${conversation.id}/messages`, {
    data: { content: 'This must not be stored without a verified provider' },
  });
  expect(gated.status()).toBe(409);
  expect(gated.headers()['content-type']).toContain('application/json');
  const gatedBody = (await gated.json()) as { error: { code: string; message: string } };
  expect(gatedBody.error.code).toBe('conflict');
  expect(gatedBody.error.message).toMatch(/Gemini|verify/i);

  const detail = await request.get(`/api/conversations/${conversation.id}`);
  expect(detail.status()).toBe(200);
  const detailBody = (await detail.json()) as {
    conversation: { messageCount: number; messages: unknown[] };
  };
  expect(detailBody.conversation.messageCount).toBe(0);
  expect(detailBody.conversation.messages).toHaveLength(0);

  const listed = await request.get('/api/conversations?limit=5');
  expect(listed.status()).toBe(200);
  const listBody = (await listed.json()) as { items: Array<{ id: string }> };
  expect(listBody.items.some((item) => item.id === conversation.id)).toBe(true);

  const renamed = await request.patch(`/api/conversations/${conversation.id}`, {
    data: { title: 'Renamed by API' },
  });
  expect(renamed.status()).toBe(200);

  const removed = await request.delete(`/api/conversations/${conversation.id}`);
  expect(removed.status()).toBe(200);

  const gone = await request.get(`/api/conversations/${conversation.id}`);
  expect(gone.status()).toBe(404);

  const invalid = await request.post('/api/conversations', { data: { title: 42 } });
  expect(invalid.status()).toBe(422);
});
