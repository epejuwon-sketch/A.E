import { expect, test } from '@playwright/test';

import { expectNoHorizontalOverflow, signIn, uniqueLabel } from './helpers';

test('a conversation survives a reload, appears in history and can be managed', async ({
  page,
}) => {
  const message = uniqueLabel('E2E conversation');
  await signIn(page);

  await page.getByLabel('Message A E').fill(message);
  await page.getByRole('button', { name: 'Send message' }).click();

  await expect(page).toHaveURL(/\/chat\/[0-9a-f-]+$/);
  const transcript = page.getByRole('list', { name: 'Messages' });
  await expect(transcript.getByText(message)).toBeVisible();
  await expect(page.getByText(/Messages are saved/)).toBeVisible();
  await expectNoHorizontalOverflow(page);

  await page.reload();
  await expect(page.getByRole('list', { name: 'Messages' }).getByText(message)).toBeVisible();

  await page.getByRole('button', { name: 'Rename conversation' }).click();
  const titleInput = page.getByLabel('Conversation title');
  await titleInput.fill(message);
  await page.getByRole('button', { name: 'Save title' }).click();
  await expect(page.getByRole('heading', { name: message })).toBeVisible();

  await page.getByRole('button', { name: 'Save conversation' }).click();
  await expect(page.getByRole('button', { name: 'Unsave conversation' })).toBeVisible();

  await page.goto('/history');
  const row = page.locator('li', { hasText: message }).first();
  await expect(row).toBeVisible();
  await expect(row.getByText('Saved')).toBeVisible();
  await expectNoHorizontalOverflow(page);

  await row.getByRole('link', { name: message }).click();
  await expect(page.getByRole('heading', { name: message })).toBeVisible();

  await page.getByRole('button', { name: 'Delete conversation' }).click();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page).toHaveURL(/\/history$/);
  await expect(page.getByText(message)).toHaveCount(0);
});

test('the conversation API enforces a durable, owner-scoped contract', async ({ request }) => {
  const login = await request.post('/api/auth/login', {
    data: { passphrase: 'ae-test-owner-passphrase' },
  });
  expect(login.status()).toBe(201);

  const created = await request.post('/api/conversations', { data: {} });
  expect(created.status()).toBe(201);
  const { conversation } = (await created.json()) as { conversation: { id: string } };

  const appended = await request.post(`/api/conversations/${conversation.id}/messages`, {
    data: { content: 'First durable message' },
  });
  expect(appended.status()).toBe(201);

  const detail = await request.get(`/api/conversations/${conversation.id}`);
  expect(detail.status()).toBe(200);
  const detailBody = (await detail.json()) as {
    conversation: {
      messageCount: number;
      preview: string | null;
      messages: Array<{ content: string }>;
    };
  };
  expect(detailBody.conversation.messageCount).toBe(1);
  expect(detailBody.conversation.messages[0]?.content).toBe('First durable message');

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
