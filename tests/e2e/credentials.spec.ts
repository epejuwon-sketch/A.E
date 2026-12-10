import { expect, test } from '@playwright/test';

import { expectNoHorizontalOverflow, signIn } from './helpers';

test.setTimeout(90_000);

const variableByProject: Record<string, { name: string; value: string; secret: boolean }> = {
  'iphone-xr': { name: 'GEMINI_API_KEY', value: 'AIza-e2e-fake-key-1234567890', secret: true },
  'android-phone': {
    name: 'GEMINI_IMAGE_MODEL',
    value: 'e2e-image-model-android',
    secret: false,
  },
  ipad: {
    name: 'GEMINI_IMAGE_EDIT_MODEL',
    value: 'e2e-image-edit-model-ipad',
    secret: false,
  },
  desktop: { name: 'GEMINI_TTS_MODEL', value: 'e2e-tts-model-desktop', secret: false },
};

test('credentials can be imported, never echoed, and revoked with exact confirmation', async ({
  page,
}, testInfo) => {
  const credential = variableByProject[testInfo.project.name] ?? variableByProject.desktop!;
  await signIn(page);
  await page.goto('/settings/integrations/credentials');
  await expect(page.getByRole('heading', { name: 'Credential vault', level: 1 })).toBeVisible();
  await expect(page.getByText('Provider health')).toBeVisible();
  await expectNoHorizontalOverflow(page);

  const content = `${credential.name}=${credential.value}\n`;
  await page.getByLabel('Upload .env or .txt').setInputFiles({
    name: 'a-e-credentials.env',
    mimeType: 'text/plain',
    buffer: Buffer.from(content),
  });
  await page.getByRole('button', { name: 'Preview detected variables' }).click();
  await expect(page.getByRole('heading', { name: 'Detected variables' })).toBeVisible();
  await expect(page.getByText(credential.name, { exact: true }).first()).toBeVisible();
  await expectNoHorizontalOverflow(page);

  await page.getByRole('button', { name: /Import 1 selected/ }).click();
  await expect(page.getByText(/Imported 1 credential/)).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('body')).not.toContainText(credential.value);
  const storedCard = page
    .locator('.ae-vault__credential')
    .filter({ hasText: credential.name })
    .first();
  await expect(storedCard).toBeVisible();

  const response = await page.request.get('/api/vault/credentials');
  expect(response.status()).toBe(200);
  const body = await response.text();
  expect(body).not.toContain(credential.value);
  expect(body).not.toContain('ciphertext');

  if (testInfo.project.name === 'iphone-xr') {
    const [validateResponse] = await Promise.all([
      page.waitForResponse((response) => response.url().includes('/api/vault/providers/')),
      page.getByRole('button', { name: 'Validate provider' }).first().click(),
    ]);
    expect(validateResponse.status()).toBe(200);
    const validation = (await validateResponse.json()) as {
      provider: { state: string; configured: boolean; vaultManaged: string[] };
    };
    expect(validation.provider.state).not.toBe('VERIFIED');
    expect(validation.provider.configured).toBe(true);
    expect(validation.provider.vaultManaged).toContain('GEMINI_API_KEY');
    await expect(
      page.getByText(new RegExp(`Google Gemini: ${validation.provider.state}`)),
    ).toBeVisible();
  }

  await storedCard.getByRole('button', { name: 'Revoke credential' }).click();
  const confirm = storedCard.getByLabel(`Type ${credential.name} to confirm revocation`);
  await expect(storedCard.getByRole('button', { name: 'Confirm revoke' })).toBeDisabled();
  await confirm.fill(credential.name);
  await expect(storedCard.getByRole('button', { name: 'Confirm revoke' })).toBeEnabled();
  await storedCard.getByRole('button', { name: 'Confirm revoke' }).click();
  await expect(page.getByText(new RegExp(`${credential.name} was revoked`))).toBeVisible({
    timeout: 20_000,
  });
  await expectNoHorizontalOverflow(page);

  if (testInfo.project.name === 'desktop') {
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Credential vault', level: 1 })).toBeVisible();
    await expectNoHorizontalOverflow(page);
  }
});
