import { expect, type Page } from '@playwright/test';

export const OWNER_PASSPHRASE = 'ae-test-owner-passphrase';
export const ADMIN_PASSPHRASE = 'ae-test-admin-passphrase';

export async function signIn(page: Page, passphrase: string = OWNER_PASSPHRASE): Promise<void> {
  await page.goto('/chat');
  await page.waitForLoadState('networkidle');
  const submit = page.getByRole('button', { name: 'Sign in with passphrase' });
  await page.getByLabel('Passphrase').fill(passphrase);
  await expect(submit).toBeEnabled();
  await submit.click();
  await expect(page.getByLabel('Message A E')).toBeVisible();
}

export async function signOut(page: Page): Promise<void> {
  await page.goto('/settings');
  await page.getByRole('button', { name: 'Sign out of this device' }).click();
  await expect(page.getByText(/No session is active/)).toBeVisible();
}

export function uniqueLabel(prefix: string): string {
  return `${prefix} ${Date.now().toString(36)} ${Math.random().toString(36).slice(2, 7)}`;
}

export async function expectNoHorizontalOverflow(page: Page): Promise<void> {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
}
