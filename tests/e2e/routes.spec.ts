import { expect, test } from '@playwright/test';

const routes = [
  { path: '/chat', title: /Chat/ },
  { path: '/integrations', title: /Integrations/ },
  { path: '/history', title: /History/ },
  { path: '/settings', title: /Settings/ },
  { path: '/settings/integrations/discovered-accounts', title: /Discovered accounts/ },
  { path: '/caravan', title: /CARAVAN/ },
  { path: '/media', title: /Media/ },
  { path: '/studio', title: /Creative Studio/ },
  { path: '/video-studio', title: /Video Studio/ },
  { path: '/vigil', title: /VIGIL/ },
  { path: '/business-intelligence', title: /Business Intelligence/ },
  { path: '/business-operations', title: /Business Operations/ },
];

for (const route of routes) {
  test(`${route.path} renders cleanly without horizontal overflow`, async ({ page }) => {
    const consoleErrors: string[] = [];
    page.on('console', (message) => {
      if (message.type() === 'error') consoleErrors.push(message.text());
    });
    page.on('pageerror', (error) => consoleErrors.push(error.message));

    const response = await page.goto(route.path, { waitUntil: 'networkidle' });
    expect(response?.status()).toBe(200);
    await expect(page).toHaveTitle(route.title);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.locator('.ae-app-shell')).toBeVisible();

    const overflow = await page.evaluate(() => {
      const documentOverflow =
        document.documentElement.scrollWidth - document.documentElement.clientWidth;
      const containers = [...document.querySelectorAll<HTMLElement>('.ae-page, .ae-chat__scroll')];
      const containerOverflow = containers.map(
        (element) => element.scrollWidth - element.clientWidth,
      );
      return { documentOverflow, containerOverflow };
    });

    expect(overflow.documentOverflow).toBeLessThanOrEqual(1);
    for (const value of overflow.containerOverflow) expect(value).toBeLessThanOrEqual(1);
    expect(consoleErrors).toEqual([]);
  });
}

test('the root redirects to the conversation', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveURL(/\/chat$/);
});

test('unknown routes show the honest not-found surface', async ({ page }) => {
  const response = await page.goto('/does-not-exist');
  expect(response?.status()).toBe(404);
  await expect(page.getByRole('heading', { name: 'Nothing here' })).toBeVisible();
});

test('navigation moves between all five destinations', async ({ page }) => {
  await page.goto('/chat');
  const nav = page.getByRole('navigation', { name: 'Primary' });
  const links = nav.getByRole('link');

  for (const label of ['Integrations', 'History', 'Settings', 'CARAVAN', 'Chat']) {
    await links.filter({ hasText: label }).first().click();
    await page.waitForURL(
      new RegExp(`/${label.toLowerCase() === 'caravan' ? 'caravan' : label.toLowerCase()}$`),
    );
    await expect(
      page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: label }),
    ).toHaveAttribute('aria-current', 'page');
  }
});
