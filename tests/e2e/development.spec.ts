import { expect, test } from '@playwright/test';

import { expectNoHorizontalOverflow, signIn, uniqueLabel } from './helpers';

test('development workspaces require authentication', async ({ request }) => {
  const response = await request.get('/api/development/workspaces');
  expect(response.status()).toBe(401);
});

test('owner can create, inspect and close an isolated workspace', async ({ request, baseURL }) => {
  const login = await request.post('/api/auth/login', {
    data: { passphrase: 'ae-test-owner-passphrase' },
  });
  expect(login.status()).toBe(201);

  const name = uniqueLabel('Workspace');
  const created = await request.post('/api/development/workspaces', {
    data: { name, projectType: 'website' },
  });
  expect(created.status()).toBe(201);
  const body = (await created.json()) as { workspace: { id: string; status: string } };
  expect(body.workspace.status).toBe('active');

  const createdFile = await request.post(`/api/development/workspaces/${body.workspace.id}/files`, {
    data: { path: 'index.html', content: '<h1>A E</h1>' },
  });
  expect(createdFile.status()).toBe(201);

  const read = await request.get(
    `/api/development/workspaces/${body.workspace.id}/file?path=index.html`,
  );
  expect(read.status()).toBe(200);
  const readBody = (await read.json()) as { content: string; consistent: boolean };
  expect(readBody.content).toBe('<h1>A E</h1>');
  expect(readBody.consistent).toBe(true);

  const largeContent = 'x'.repeat(40_000);
  const largeFile = await request.post(`/api/development/workspaces/${body.workspace.id}/files`, {
    data: { path: 'notes.txt', content: largeContent },
  });
  expect(largeFile.status()).toBe(201);
  const largeRead = await request.get(
    `/api/development/workspaces/${body.workspace.id}/file?path=notes.txt`,
  );
  expect(((await largeRead.json()) as { content: string }).content).toHaveLength(40_000);

  const revisions = await request.get(
    `/api/development/workspaces/${body.workspace.id}/revisions?path=index.html`,
  );
  expect(revisions.status()).toBe(200);
  const revisionsBody = (await revisions.json()) as { revisions: unknown[] };
  expect(revisionsBody.revisions.length).toBeGreaterThanOrEqual(1);

  const traversal = await request.post(`/api/development/workspaces/${body.workspace.id}/files`, {
    data: { path: '../escape.txt', content: 'no' },
  });
  expect(traversal.status()).toBe(422);

  const detail = await request.get(`/api/development/workspaces/${body.workspace.id}`);
  expect(detail.status()).toBe(200);
  const detailBody = (await detail.json()) as {
    workspace: { rootPath?: string; files: unknown[] };
  };
  expect(detailBody.workspace.rootPath).toBeUndefined();
  expect(detailBody.workspace.files).toHaveLength(2);

  const closed = await request.patch(`/api/development/workspaces/${body.workspace.id}`, {
    data: {},
    headers: { origin: baseURL ?? 'http://127.0.0.1:3000' },
  });
  expect(closed.status()).toBe(200);

  const blocked = await request.post(`/api/development/workspaces/${body.workspace.id}/files`, {
    data: { path: 'after-close.txt', content: 'no' },
  });
  expect(blocked.status()).toBe(409);
});

test('settings shows the development workspace surface without overflow', async ({ page }) => {
  await signIn(page);
  await page.goto('/settings');
  await expect(page.getByRole('heading', { name: 'Development workspaces' })).toBeVisible();
  await expect(page.getByText(/owner-scoped workspaces/)).toBeVisible();
  await expect(page.getByText(/No workspaces yet|Workspaces/).first()).toBeVisible();
  await expectNoHorizontalOverflow(page);
});
