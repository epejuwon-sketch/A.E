import { expect, test, type Page } from '@playwright/test';

import { expectNoHorizontalOverflow, signIn, uniqueLabel } from './helpers';

test.setTimeout(90_000);

async function createGame(page: Page, name: string): Promise<{ id: string }> {
  const response = await page.request.post('/api/game-studio/projects', {
    data: {
      name,
      templateId: 'platformer',
      description: 'A playable end-to-end verification game.',
      brief: 'Collect the shards and reach the exit.',
    },
  });
  expect(response.status()).toBe(201);
  const body = (await response.json()) as { project: { id: string } };
  return body.project;
}

test('a game is created, played and saved as a new version', async ({ page }) => {
  await signIn(page);
  const name = uniqueLabel('Game check');
  const project = await createGame(page, name);

  await page.goto('/game-studio');
  await expect(page.getByRole('heading', { name: 'Game Studio' })).toBeVisible();
  await expect(page.getByText(name, { exact: true }).first()).toBeVisible();
  await expectNoHorizontalOverflow(page);

  await page.goto(`/game-studio/${project.id}`);
  await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();
  await expect(page.getByText(/Version 1 ·/)).toBeVisible();
  await expectNoHorizontalOverflow(page);

  const frame = page.frameLocator('iframe[title="Playable game preview"]');
  await expect(frame.locator('body')).toHaveAttribute('data-ae-game-ready', 'true', {
    timeout: 30_000,
  });
  await frame.getByRole('button', { name: 'Start game' }).dispatchEvent('click');
  await expect(frame.locator('body')).toHaveAttribute('data-ae-status', 'playing');
  const before = Number(await frame.locator('body').getAttribute('data-ae-player-x'));
  if (test.info().project.name === 'desktop') {
    await frame
      .locator('body')
      .evaluate(() =>
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })),
      );
    await page.waitForTimeout(400);
    await frame
      .locator('body')
      .evaluate(() =>
        window.dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowRight', bubbles: true })),
      );
  } else {
    const right = frame.locator('.ae-game-touch__right');
    await right.dispatchEvent('pointerdown', { pointerId: 1, pointerType: 'touch' });
    await page.waitForTimeout(400);
    await right.dispatchEvent('pointerup', { pointerId: 1, pointerType: 'touch' });
  }
  await expect
    .poll(async () => Number(await frame.locator('body').getAttribute('data-ae-player-x')))
    .toBeGreaterThan(before);

  await page.getByRole('button', { name: 'Game', exact: true }).click();
  await page.getByLabel('Title').fill(`${name} revised`);
  await expect(page.getByText(/unsaved changes/)).toBeVisible();
  await page.getByRole('button', { name: 'Save version' }).click();
  await expect(page.getByText('Saved version 2.')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText(/Version 2 ·/)).toBeVisible();
  await expectNoHorizontalOverflow(page);
});
