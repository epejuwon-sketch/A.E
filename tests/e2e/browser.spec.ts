import { expect, test } from '@playwright/test';

import { signIn } from './helpers';

test('browser automation reports an unavailable runtime honestly', async ({ page }) => {
  await signIn(page);
  await page.goto('/settings');

  const section = page.locator('.ae-browser');
  await expect(section.getByText('Browser automation')).toBeVisible();
  await expect(
    section.getByText(/Docker socket does not exist|Docker is unavailable/),
  ).toBeVisible();
  await expect(section.getByText('not verified')).toBeVisible();
  await expect(section.getByRole('button', { name: 'Start browser session' })).toBeDisabled();
  await expect(section.getByText('No browser sessions yet.')).toBeVisible();
});
