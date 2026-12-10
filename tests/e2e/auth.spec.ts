import { expect, test } from '@playwright/test';

import { ADMIN_PASSPHRASE, OWNER_PASSPHRASE, signIn, signOut } from './helpers';

test('private pages show the sign-in panel when no session exists', async ({ page }) => {
  await page.goto('/history');

  await expect(page.getByRole('heading', { name: 'History is private' })).toBeVisible();
  await expect(page.getByLabel('Passphrase')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Open history' })).toHaveCount(0);
});

test('a wrong passphrase is rejected without a session', async ({ page }) => {
  await page.goto('/chat');
  await page.getByLabel('Passphrase').fill('this is not the passphrase');
  await page.getByRole('button', { name: 'Sign in with passphrase' }).click();

  await expect(page.getByText('Authentication required.')).toBeVisible();
  await expect(page.getByLabel('Message A E')).toHaveCount(0);

  const session = await page.request.get('/api/session');
  await expect(session.json()).resolves.toMatchObject({ authenticated: false });
});

test('the owner passphrase issues a member session', async ({ page }) => {
  await signIn(page, OWNER_PASSPHRASE);

  const session = await page.request.get('/api/session');
  await expect(session.json()).resolves.toMatchObject({
    authenticated: true,
    role: 'member',
  });
});

test('the administrative passphrase grants CARAVAN access', async ({ page }) => {
  await signIn(page, ADMIN_PASSPHRASE);

  const session = await page.request.get('/api/session');
  await expect(session.json()).resolves.toMatchObject({ authenticated: true, role: 'admin' });

  await page.goto('/caravan');
  await expect(page.getByRole('heading', { name: 'Funding Operations' })).toBeVisible();
});

test('signing out revokes the session on the server', async ({ page }) => {
  await signIn(page);
  await signOut(page);

  const session = await page.request.get('/api/session');
  await expect(session.json()).resolves.toMatchObject({ authenticated: false });

  const conversations = await page.request.get('/api/conversations');
  expect(conversations.status()).toBe(401);
});

test('conversation APIs reject unauthenticated and cross-origin writes', async ({
  request,
  baseURL,
}) => {
  const anonymous = await request.get('/api/conversations');
  expect(anonymous.status()).toBe(401);

  const login = await request.post('/api/auth/login', {
    data: { passphrase: OWNER_PASSPHRASE },
  });
  expect(login.status()).toBe(201);

  const crossOrigin = await request.post('/api/conversations', {
    data: {},
    headers: { origin: 'https://evil.example' },
  });
  expect(crossOrigin.status()).toBe(403);

  const sameOrigin = await request.post('/api/conversations', {
    data: {},
    headers: { origin: baseURL ?? 'http://127.0.0.1:3000' },
  });
  expect(sameOrigin.status()).toBe(201);
});
