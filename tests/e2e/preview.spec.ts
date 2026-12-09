import { expect, test } from '@playwright/test';

import { expectNoHorizontalOverflow, signIn, uniqueLabel } from './helpers';

const enabled = process.env.A_E_PREVIEW_E2E === '1';

test.describe('isolated preview runtime', () => {
  test.skip(!enabled, 'Set A_E_PREVIEW_E2E=1 with a Docker socket to run preview E2E.');

  test('owner can start, inspect, verify and stop a private preview', async ({ page, request }) => {
    await signIn(page);
    const login = await request.post('/api/auth/login', {
      data: { passphrase: 'ae-test-owner-passphrase' },
    });
    expect(login.status()).toBe(201);

    const workspace = await request.post('/api/development/workspaces', {
      data: { name: uniqueLabel('Preview E2E'), projectType: 'website' },
    });
    expect(workspace.status()).toBe(201);
    const workspaceId = ((await workspace.json()) as { workspace: { id: string } }).workspace.id;

    const html = `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/styles.css"><title>A E preview</title></head><body><main><h1>Isolated preview works</h1><p>This page is served by the private Docker preview runtime.</p></main></body></html>`;
    for (const file of [
      { path: 'index.html', content: html },
      {
        path: 'styles.css',
        content:
          'body{margin:0;padding:2rem;background:#08080a;color:#eee;font-family:system-ui}main{max-width:42rem;margin:0 auto}',
      },
    ]) {
      const created = await request.post(`/api/development/workspaces/${workspaceId}/files`, {
        data: file,
      });
      expect(created.status()).toBe(201);
    }

    const created = await request.post('/api/previews', {
      data: { workspaceId, expiresMinutes: 10 },
    });
    expect(created.status()).toBe(201);
    const preview = (await created.json()) as {
      preview: { id: string; state: string; healthStatus: string };
      previewUrl: string;
    };
    expect(preview.preview.state).toBe('healthy');
    expect(preview.preview.healthStatus).toBe('healthy');

    await page.goto(preview.previewUrl);
    await expect(page.getByRole('heading', { name: 'Isolated preview works' })).toBeVisible();
    await expectNoHorizontalOverflow(page);
    const background = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    expect(background).not.toBe('rgba(0, 0, 0, 0)');

    const verification = await request.post(`/api/previews/${preview.preview.id}/verify`, {
      data: {},
    });
    expect(verification.status()).toBe(200);
    const verificationBody = (await verification.json()) as {
      verification: { status: string; report: { screenshots: unknown[]; issues: unknown[] } };
    };
    expect(verificationBody.verification.status).toBe('passed');
    expect(verificationBody.verification.report.screenshots).toHaveLength(5);
    expect(verificationBody.verification.report.issues).toEqual([]);

    const screenshot = await request.get(`/api/previews/${preview.preview.id}/screenshot`);
    expect(screenshot.status()).toBe(200);
    expect(screenshot.headers()['content-type']).toBe('image/png');

    const stopped = await request.post(`/api/previews/${preview.preview.id}/stop`, { data: {} });
    expect(stopped.status()).toBe(200);
    const denied = await request.get(preview.previewUrl);
    expect([403, 409, 404]).toContain(denied.status());
  });

  test('preview access requires authentication', async ({ request }) => {
    const response = await request.get('/api/previews');
    expect(response.status()).toBe(401);
  });
});
