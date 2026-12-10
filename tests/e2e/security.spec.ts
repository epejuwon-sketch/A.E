import { expect, test } from '@playwright/test';

test('documents carry a nonce-based content security policy', async ({ page }) => {
  const response = await page.goto('/chat', { waitUntil: 'networkidle' });
  const headers = response?.headers() ?? {};

  expect(headers['content-security-policy']).toContain("default-src 'self'");
  expect(headers['content-security-policy']).toMatch(/script-src[^;]*'nonce-[^']+'/);
  expect(headers['content-security-policy']).toContain("frame-ancestors 'none'");
  expect(headers['content-security-policy']).toContain("object-src 'none'");
  expect(headers['x-frame-options']).toBe('DENY');
  expect(headers['x-content-type-options']).toBe('nosniff');
  expect(headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
  expect(headers['permissions-policy']).toContain('camera=()');
  expect(headers['x-powered-by']).toBeUndefined();
  expect(headers['x-request-id']).toMatch(/[0-9a-f-]{36}/);
});

test('health reports configuration without leaking secrets', async ({ request }) => {
  const response = await request.get('/api/health');
  expect(response.status()).toBe(200);

  const body = (await response.json()) as {
    status: string;
    checks: { intelligence: { state: string; verified: boolean } };
    environment: string;
  };

  expect(body.status).toBe('ok');
  expect(body.checks.intelligence.state).toBe('unconfigured');
  expect(body.checks.intelligence.verified).toBe(false);

  const raw = JSON.stringify(body);
  expect(raw).not.toContain('GEMINI_API_KEY=');
  expect(raw).not.toContain('SESSION_SECRET');
});

test('session inspection is honest and cache-free', async ({ request }) => {
  const response = await request.get('/api/session');
  expect(response.status()).toBe(200);
  expect(response.headers()['cache-control']).toContain('no-store');

  const body = (await response.json()) as {
    authenticated: boolean;
    role: string | null;
    devSessionEnabled: boolean;
  };
  expect(body.authenticated).toBe(false);
  expect(body.role).toBeNull();
  expect(body.devSessionEnabled).toBe(false);
});

test('development session creation is refused by default', async ({ request, baseURL }) => {
  const response = await request.post('/api/session', {
    data: { role: 'admin' },
    headers: { origin: baseURL ?? 'http://127.0.0.1:3000' },
  });
  expect(response.status()).toBe(403);
  const body = (await response.json()) as { error: { code: string } };
  expect(body.error.code).toBe('forbidden');
});

test('cross-origin session creation is rejected', async ({ request }) => {
  const response = await request.post('/api/session', {
    data: { role: 'member' },
    headers: { origin: 'https://evil.example' },
  });
  expect(response.status()).toBe(403);
});

test('CARAVAN status requires the administrative role', async ({ request }) => {
  const response = await request.get('/api/caravan/status');
  expect(response.status()).toBe(403);
  const body = (await response.json()) as { error: { code: string } };
  expect(body.error.code).toBe('forbidden');
});

test('multimodal and media APIs require an owner session', async ({ request }) => {
  const status = await request.get('/api/multimodal/status');
  expect(status.status()).toBe(401);
  const media = await request.get('/api/media');
  expect(media.status()).toBe(401);
  const removed = await request.delete('/api/media/example');
  expect(removed.status()).toBe(401);
});

test('Creative Studio APIs require an owner session', async ({ request, baseURL }) => {
  const projects = await request.get('/api/studio/projects');
  expect(projects.status()).toBe(401);
  const status = await request.get('/api/studio/status');
  expect(status.status()).toBe(401);
  const created = await request.post('/api/studio/projects', {
    data: { name: 'Unauthorised studio' },
    headers: { origin: baseURL ?? 'http://127.0.0.1:3000' },
  });
  expect(created.status()).toBe(401);
  const removed = await request.delete('/api/studio/projects/example');
  expect(removed.status()).toBe(401);
});

test('Video Studio APIs require an owner session', async ({ request, baseURL }) => {
  const projects = await request.get('/api/video-studio/projects');
  expect(projects.status()).toBe(401);
  const status = await request.get('/api/video-studio/status');
  expect(status.status()).toBe(401);
  const created = await request.post('/api/video-studio/projects', {
    data: { name: 'Unauthorised video' },
    headers: { origin: baseURL ?? 'http://127.0.0.1:3000' },
  });
  expect(created.status()).toBe(401);
  const removed = await request.delete('/api/video-studio/projects/example');
  expect(removed.status()).toBe(401);
});

test('Credential vault APIs require an owner session', async ({ request, baseURL }) => {
  const list = await request.get('/api/vault/credentials');
  expect(list.status()).toBe(401);
  const environment = await request.get('/api/vault/environment');
  expect(environment.status()).toBe(401);
  const preview = await request.post('/api/vault/credentials/preview', {
    data: { content: 'GEMINI_API_KEY=AIza-unauthorised-1234567890' },
    headers: { origin: baseURL ?? 'http://127.0.0.1:3000' },
  });
  expect(preview.status()).toBe(401);
  const validate = await request.post('/api/vault/providers/gemini/validate', {
    headers: { origin: baseURL ?? 'http://127.0.0.1:3000' },
  });
  expect(validate.status()).toBe(401);
  const crossOrigin = await request.post('/api/vault/credentials/preview', {
    data: { content: 'GEMINI_API_KEY=AIza-unauthorised-1234567890' },
    headers: { origin: 'https://evil.example' },
  });
  expect(crossOrigin.status()).toBe(403);
});

test('the manifest and icons are served', async ({ request }) => {
  const manifest = await request.get('/manifest.webmanifest');
  expect(manifest.status()).toBe(200);
  expect(await manifest.text()).toContain('"short_name":"A E"');

  const icon = await request.get('/icons/apple-touch-icon.png');
  expect(icon.status()).toBe(200);
  expect(icon.headers()['content-type']).toContain('image/png');
});
