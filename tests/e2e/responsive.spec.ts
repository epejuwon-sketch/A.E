import { expect, test } from '@playwright/test';

import { expectNoHorizontalOverflow, signIn, uniqueLabel } from './helpers';

test('the shell adapts to the active viewport', async ({ page }) => {
  await signIn(page);
  const width = page.viewportSize()?.width ?? 0;

  if (width < 768) {
    await expect(page.locator('.ae-tabbar')).toBeVisible();
    await expect(page.locator('.ae-rail')).toBeHidden();
  } else {
    await expect(page.locator('.ae-rail')).toBeVisible();
    await expect(page.locator('.ae-tabbar')).toBeHidden();
  }

  if (width >= 1024) {
    await expect(page.locator('.ae-nav-link__label').first()).toBeVisible();
  }

  await expect(page.locator('.ae-composer')).toBeVisible();
  await expect(page.locator('#ae-composer')).toBeVisible();
});

test('the composer follows the visual viewport', async ({ page }) => {
  await signIn(page);
  const height = await page.evaluate(() =>
    getComputedStyle(document.documentElement).getPropertyValue('--ae-viewport-height').trim(),
  );
  expect(height).not.toBe('');
  expect(height.endsWith('px')).toBe(true);
});

test('touch targets are large enough on phones', async ({ page }) => {
  test.skip((page.viewportSize()?.width ?? 1024) >= 768, 'tab bar only exists below 768px');
  await signIn(page);

  const tabs = page.locator('.ae-tab');
  const count = await tabs.count();
  expect(count).toBe(5);

  for (let index = 0; index < count; index += 1) {
    const box = await tabs.nth(index).boundingBox();
    expect(box).not.toBeNull();
    expect(box!.height).toBeGreaterThanOrEqual(44);
    expect(box!.width).toBeGreaterThanOrEqual(44);
  }
});

test('landscape phones keep the interface usable', async ({ page }) => {
  test.skip((page.viewportSize()?.width ?? 1024) >= 768, 'phone-only check');
  await page.setViewportSize({ width: 896, height: 414 });
  await signIn(page);

  await expect(page.locator('.ae-composer')).toBeVisible();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
});

test('the composer explains the Gemini verification requirement', async ({ page }) => {
  await signIn(page);
  const send = page.getByRole('button', { name: 'Send message' });
  await expect(send).toBeDisabled();
  await expect(page.locator('#ae-composer-status')).toContainText(
    /Gemini is not configured|Verify Gemini/i,
  );
  await expect(page.getByRole('link', { name: 'Open intelligence settings' })).toBeVisible();
  await expect(page.getByRole('group', { name: 'Starting points' })).toHaveCount(0);
});

test('CARAVAN is restricted without an administrative session', async ({ page }) => {
  await page.goto('/caravan', { waitUntil: 'networkidle' });
  await expect(page.getByText('Access not granted')).toBeVisible();
  await expect(page.getByText('Restricted')).toBeVisible();
  await expect(page.getByText('Funding data')).toHaveCount(0);
});

test('an image attachment stays inside the viewport and keeps phone controls tappable', async ({
  page,
}) => {
  await signIn(page);
  const created = await page.request.post('/api/conversations', {
    data: { title: uniqueLabel('Attachment viewport') },
  });
  expect(created.status()).toBe(201);
  const { conversation } = (await created.json()) as { conversation: { id: string } };
  await page.goto(`/chat/${conversation.id}`);

  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2n0kAAAAASUVORK5CYII=',
    'base64',
  );
  await page.locator('input[type="file"]').setInputFiles({
    name: 'one-pixel.png',
    mimeType: 'image/png',
    buffer: png,
  });
  await expect(page.getByRole('img', { name: 'one-pixel.png' })).toBeVisible();
  await expect(page.getByText('Text extracted')).toHaveCount(0);
  await expectNoHorizontalOverflow(page);

  if ((page.viewportSize()?.width ?? 1024) < 768) {
    const add = page.getByRole('button', { name: 'Add image, document or audio' });
    const box = await add.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.width).toBeGreaterThanOrEqual(44);
    expect(box!.height).toBeGreaterThanOrEqual(44);
  }

  await page.getByRole('button', { name: 'Remove one-pixel.png' }).click();
  await expect(page.getByRole('img', { name: 'one-pixel.png' })).toHaveCount(0);
});

test('the media library and image studio fit the active viewport', async ({ page }) => {
  await signIn(page);
  await page.goto('/media', { waitUntil: 'networkidle' });
  await expect(page.getByRole('heading', { level: 1, name: 'Media' })).toBeVisible();
  await expectNoHorizontalOverflow(page);

  const created = await page.request.post('/api/conversations', {
    data: { title: uniqueLabel('Image studio viewport') },
  });
  expect(created.status()).toBe(201);
  const { conversation } = (await created.json()) as { conversation: { id: string } };
  await page.goto(`/chat/${conversation.id}`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Open image studio' }).click();
  await expect(
    page.getByText(/Image generation is|Image generation requires|Add GEMINI_API_KEY/),
  ).toBeVisible();
  await expectNoHorizontalOverflow(page);
});
