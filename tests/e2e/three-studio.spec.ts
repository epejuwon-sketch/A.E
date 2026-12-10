import { expect, test, type Page } from '@playwright/test';

import { expectNoHorizontalOverflow, signIn, uniqueLabel } from './helpers';

async function createProject(
  page: Page,
  name: string,
  templateId = 'vehicle',
): Promise<{ id: string; currentVersion: number }> {
  const response = await page.request.post('/api/3d-studio/projects', {
    data: {
      name,
      templateId,
      description: 'A private 3D workspace check.',
      brief: 'Procedural geometry with honest rendering limits.',
    },
  });
  expect(response.status()).toBe(201);
  const body = (await response.json()) as {
    project: { id: string; currentVersion: number };
  };
  return body.project;
}

async function waitForRender(page: Page): Promise<void> {
  const canvas = page.locator('canvas.ae-three-canvas');
  await expect(canvas).toBeVisible({ timeout: 30_000 });
  await expect(canvas).toHaveAttribute('data-rendered', 'true', { timeout: 30_000 });
  await expect
    .poll(async () => Number(await canvas.getAttribute('data-triangles')), { timeout: 15_000 })
    .toBeGreaterThan(0);
}

test('the 3D Studio library and a project render real WebGL geometry', async ({ page }) => {
  await signIn(page);
  const name = uniqueLabel('3D render');
  const project = await createProject(page, name);
  await page.goto('/3d-studio');
  await expect(page.getByRole('heading', { name: 'Build worlds in the browser.' })).toBeVisible();
  await expect(page.getByText(name, { exact: true }).first()).toBeVisible();
  await expectNoHorizontalOverflow(page);

  await page.goto(`/3d-studio/${project.id}`);
  await waitForRender(page);
  await expect(page.getByRole('heading', { name })).toBeVisible();
  await expect(page.getByText(/Version 1 ·/)).toBeVisible();
  await expect(page.getByTestId('three-game-hud')).toHaveCount(0);
  await page.getByRole('button', { name: 'Scene', exact: true }).click();
  await expect(page.getByRole('button', { name: /Lower body/ })).toBeVisible();
  await expectNoHorizontalOverflow(page);

  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const lights = page.locator('.ae-three-light');
  const before = await lights.count();
  await page.getByRole('button', { name: 'Add light' }).click();
  await expect(lights).toHaveCount(before + 1);
  await expect(page.getByText(/unsaved changes/)).toBeVisible();
  await expectNoHorizontalOverflow(page);
});

test('collectibles, keyframe playback and JSON export work in the browser', async ({ page }) => {
  await signIn(page);
  const project = await createProject(page, uniqueLabel('3D interactive'), 'interactive');
  await page.goto(`/3d-studio/${project.id}`);
  await waitForRender(page);
  const canvas = page.locator('canvas.ae-three-canvas');
  const box = await canvas.boundingBox();
  expect(box).not.toBeNull();
  if (!box) return;
  for (const y of [0.5, 0.45, 0.55, 0.4]) {
    await canvas.click({ position: { x: box.width / 2, y: box.height * y } });
    const score = await canvas.getAttribute('data-score');
    if (score === '1') break;
  }
  await expect(page.getByTestId('three-game-hud')).toContainText('Score 1');
  await expect(canvas).toHaveAttribute('data-score', '1');

  await page.getByRole('button', { name: 'Animate', exact: true }).click();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.getByText(/\d+\.\d+s/)).toBeVisible();
  await page.waitForTimeout(350);
  await page.getByRole('button', { name: 'Pause', exact: true }).click();

  await page.getByRole('button', { name: 'Export', exact: true }).click();
  await page.getByRole('button', { name: /Scene JSON/ }).click();
  await expect(page.getByText(/JSON exported as version 1/)).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('link', { name: 'Download' })).toBeVisible();
  await expectNoHorizontalOverflow(page);
});

test('the procedural code editor compiles and saves a new scene version', async ({ page }) => {
  await signIn(page);
  const project = await createProject(page, uniqueLabel('3D code'), 'blank');
  await page.goto(`/3d-studio/${project.id}`);
  await waitForRender(page);
  await page.getByRole('button', { name: 'Code', exact: true }).click();
  const editor = page.getByLabel('3D scene script');
  await expect(editor).toBeVisible();
  const source = await editor.inputValue();
  expect(source).toContain('scene(');
  await editor.fill(
    source.replace(
      "box({ name: 'Starter cube'",
      "sphere({ name: 'Replacement sphere', radius: 0.8, segments: 32, rings: 20, material: mat",
    ),
  );
  await page.getByRole('button', { name: 'Compile & save version' }).click();
  await expect(page.getByText(/Compiled and saved version 2/)).toBeVisible({ timeout: 20_000 });
  await page.getByRole('button', { name: 'Visual', exact: true }).click();
  await waitForRender(page);
  await expect(page.getByText(/Version 2 ·/)).toBeVisible();
  await expectNoHorizontalOverflow(page);
});
