import { expect, test } from '@playwright/test';

import { signIn } from './helpers';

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
