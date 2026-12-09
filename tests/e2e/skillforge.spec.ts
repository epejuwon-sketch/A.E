import { expect, test } from '@playwright/test';

import { expectNoHorizontalOverflow, signIn } from './helpers';

test('the Skillforge workspace renders honestly at every viewport', async ({ page }) => {
  await signIn(page);
  await page.goto('/skillforge');

  await expect(page.getByRole('heading', { name: 'SKILLFORGE' })).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'storage ready' })).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'Gemini unconfigured' })).toBeVisible();
  await expectNoHorizontalOverflow(page);

  if ((page.viewportSize()?.width ?? 1024) < 768) {
    await expect(page.locator('.ae-tab')).toHaveCount(5);
  }
});

test('the owner can install and validate a bounded draft through the API', async ({ page }) => {
  await signIn(page);
  const suffix = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const id = `skill.e2e.bounded-${suffix}`;
  const created = await page.request.post('/api/skillforge/skills', {
    data: {
      id,
      name: `E2E bounded skill ${suffix}`,
      description: 'A bounded end-to-end validation fixture for the Skillforge registry.',
      purpose: 'Prove that owner-authored drafts validate before activation.',
      category: 'research',
      type: 'instruction',
      permissions: ['read_only_research'],
      inputSchema: {
        type: 'object',
        properties: { topic: { type: 'string' } },
        required: ['topic'],
        additionalProperties: false,
      },
      outputSchema: {
        type: 'object',
        properties: { text: { type: 'string' } },
        required: ['text'],
        additionalProperties: false,
      },
      instructions: 'Answer only with documented facts and state uncertainty explicitly.',
    },
  });
  expect(created.status()).toBe(201);

  const validation = await page.request.post(`/api/skillforge/skills/${id}/validate`, {
    data: {},
  });
  expect(validation.status()).toBe(200);
  const validationBody = (await validation.json()) as {
    validation: { status: string; activatable: boolean };
  };
  expect(validationBody.validation.status).toBe('passed');
  expect(validationBody.validation.activatable).toBe(true);

  const detail = await page.request.get(`/api/skillforge/skills/${id}`);
  expect(detail.status()).toBe(200);
  const detailBody = (await detail.json()) as {
    skill: { lifecycleStatus: string; activeVersion: number | null };
  };
  expect(detailBody.skill.lifecycleStatus).toBe('awaiting_approval');
  expect(detailBody.skill.activeVersion).toBeNull();
});

test('activation waits for exact job approval and provider readiness still gates runs', async ({
  page,
}) => {
  await signIn(page);
  const suffix = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const id = `skill.e2e.approval-${suffix}`;
  const created = await page.request.post('/api/skillforge/skills', {
    data: {
      id,
      name: `E2E approval skill ${suffix}`,
      description: 'A bounded fixture for exact activation approval and provider gating.',
      purpose: 'Prove activation is never automatic and execution stays provider-gated.',
      category: 'research',
      type: 'instruction',
      permissions: ['read_only_research'],
      inputSchema: {
        type: 'object',
        properties: { topic: { type: 'string' } },
        required: ['topic'],
        additionalProperties: false,
      },
      outputSchema: {
        type: 'object',
        properties: { text: { type: 'string' } },
        required: ['text'],
        additionalProperties: false,
      },
      instructions: 'Answer only with documented facts and state uncertainty explicitly.',
    },
  });
  expect(created.status()).toBe(201);

  const validation = await page.request.post(`/api/skillforge/skills/${id}/validate`, {
    data: {},
  });
  expect(validation.status()).toBe(200);
  const validationHash = ((await validation.json()) as { validation: { validationHash: string } })
    .validation.validationHash;

  const queued = await page.request.post(`/api/skillforge/skills/${id}/jobs`, {
    data: { action: 'activate', version: 1, validationHash },
  });
  expect(queued.status()).toBe(201);
  const job = (await queued.json()) as { job: { id: string; approvalStatus: string } };
  expect(job.job.approvalStatus).toBe('pending');

  await page.request.post('/api/jobs/tick', { data: {} });
  let detail = await page.request.get(`/api/skillforge/skills/${id}`);
  expect(
    ((await detail.json()) as { skill: { activeVersion: number | null } }).skill.activeVersion,
  ).toBe(null);

  const approved = await page.request.post(`/api/jobs/${job.job.id}/actions`, {
    data: { action: 'approve' },
  });
  expect(approved.status()).toBe(200);
  await page.request.post('/api/jobs/tick', { data: {} });
  detail = await page.request.get(`/api/skillforge/skills/${id}`);
  const active = (
    (await detail.json()) as {
      skill: { activeVersion: number | null; lifecycleStatus: string; runnable: boolean };
    }
  ).skill;
  expect(active.lifecycleStatus).toBe('active');
  expect(active.activeVersion).toBe(1);
  expect(active.runnable).toBe(false);

  const blockedRun = await page.request.post(`/api/skillforge/skills/${id}/jobs`, {
    data: { action: 'run', version: 1, input: { topic: 'Gemini' } },
  });
  expect(blockedRun.status()).toBe(422);
});

test('Skillforge APIs are owner-only and reject cross-origin writes', async ({ page, request }) => {
  const anonymous = await request.get('/api/skillforge/status');
  expect(anonymous.status()).toBe(401);

  await signIn(page);
  const crossOrigin = await page.request.post('/api/skillforge/gaps', {
    data: { request: 'Research a bounded capability gap.' },
    headers: { origin: 'https://evil.example' },
  });
  expect(crossOrigin.status()).toBe(403);
});

test('gap detection uses the live capability registry without claiming completion', async ({
  page,
}) => {
  await signIn(page);
  const response = await page.request.post('/api/skillforge/gaps', {
    data: { request: 'Generate an image from a prompt and save it to Google Drive' },
  });
  expect(response.status()).toBe(201);
  const body = (await response.json()) as {
    report: { canBridgeWithSkill: boolean; blockingFactors: string[]; requirements: unknown[] };
  };
  expect(body.report.requirements.length).toBeGreaterThan(0);
  expect(body.report.blockingFactors.length).toBeGreaterThan(0);
  expect(body.report.canBridgeWithSkill).toBe(false);
});
