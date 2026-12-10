import { expect, test } from '@playwright/test';

import { expectNoHorizontalOverflow, signIn } from './helpers';

interface ResearchDetailBody {
  status: string;
  latestReport: { markdown: string } | null;
  sources: unknown[];
  evidence: unknown[];
  questions: { status: string }[];
}

test('research plans, runs and reports honestly without an external provider', async ({
  page,
  request,
}) => {
  const login = await request.post('/api/auth/login', {
    data: { passphrase: 'ae-test-owner-passphrase' },
  });
  expect(login.status()).toBe(201);

  const provider = await request.get('/api/research/providers');
  expect(provider.status()).toBe(200);
  const providerBody = (await provider.json()) as {
    provider: { state: string; configured: boolean; available: boolean; missing: string[] };
  };
  expect(providerBody.provider.state).toBe('unconfigured');
  expect(providerBody.provider.available).toBe(false);
  expect(providerBody.provider.missing).toContain('TAVILY_API_KEY');

  const crossOrigin = await request.post('/api/research', {
    headers: { origin: 'https://evil.example' },
    data: { objective: 'Cross-origin research must not be created.' },
  });
  expect(crossOrigin.status()).toBe(403);

  const invalid = await request.post('/api/research', { data: { objective: 'no' } });
  expect(invalid.status()).toBe(422);

  const badFilter = await request.get('/api/research?status=not-a-status');
  expect(badFilter.status()).toBe(422);

  const created = await request.post('/api/research', {
    data: {
      objective: `What do you remember about my project status ${Date.now()}?`,
      mode: 'internal',
    },
  });
  expect(created.status()).toBe(201);
  const createdBody = (await created.json()) as {
    research: { id: string; status: string; questions: unknown[] };
  };
  expect(createdBody.research.status).toBe('planned');
  expect(createdBody.research.questions.length).toBeGreaterThan(0);

  const edited = await request.patch(`/api/research/${createdBody.research.id}`, {
    data: { questions: [{ question: 'What is the current project status?' }] },
  });
  expect(edited.status()).toBe(200);

  const started = await request.post(`/api/research/${createdBody.research.id}/start`);
  expect(started.status()).toBe(202);

  let detail: ResearchDetailBody | null = null;
  for (let attempt = 0; attempt < 20; attempt += 1) {
    await page.waitForTimeout(250);
    const response = await request.get(`/api/research/${createdBody.research.id}`);
    expect(response.status()).toBe(200);
    const body = (await response.json()) as { research: ResearchDetailBody };
    detail = body.research;
    if (detail && detail.status !== 'running' && detail.status !== 'planned') break;
  }
  expect(['needs_review', 'completed']).toContain(detail?.status);
  expect(detail?.latestReport).not.toBeNull();
  const reportMarkdown = detail?.latestReport?.markdown ?? '';
  if (detail?.sources.length === 0) {
    expect(detail.status).toBe('needs_review');
    expect(reportMarkdown).toContain('No evidence was retrieved');
    expect(reportMarkdown).not.toMatch(/\[S\d+\]/);
    expect(detail.evidence).toHaveLength(0);
    expect(detail.questions[0]?.status).toBe('insufficient');
  } else {
    expect(detail?.status).toBe('completed');
    expect(detail?.evidence.length).toBeGreaterThan(0);
    expect(reportMarkdown).toMatch(/\[S\d+\]/);
    expect(reportMarkdown).not.toContain('No evidence was retrieved for this run');
  }

  const stages = await request.get(`/api/research/${createdBody.research.id}/stages`);
  expect(stages.status()).toBe(200);
  const stagesBody = (await stages.json()) as {
    stages: { kind: string; status: string }[];
  };
  expect(stagesBody.stages.length).toBeGreaterThanOrEqual(4);
  expect(stagesBody.stages.some((stage) => stage.kind === 'synthesis')).toBe(true);
  expect(stagesBody.stages.every((stage) => stage.status !== 'running')).toBe(true);

  const gaps = await request.get(`/api/research/${createdBody.research.id}/gaps`);
  expect(gaps.status()).toBe(200);
  const gapsBody = (await gaps.json()) as { gaps: { kind: string }[] };
  expect(Array.isArray(gapsBody.gaps)).toBe(true);

  const budget = await request.get(`/api/research/${createdBody.research.id}/budget`);
  expect(budget.status()).toBe(200);
  const budgetBody = (await budget.json()) as {
    budget: { used: { sources: number }; limits: { maxStages: number } };
  };
  expect(budgetBody.budget.limits.maxStages).toBeGreaterThan(0);
  expect(budgetBody.budget.used.sources).toBeGreaterThanOrEqual(0);

  const exported = await request.get(`/api/research/${createdBody.research.id}/export`);
  expect(exported.status()).toBe(200);
  expect(exported.headers()['content-type']).toContain('text/markdown');
  expect(await exported.text()).toBe(reportMarkdown);

  await signIn(page);
  await page.goto('/research');
  await expect(page.getByRole('heading', { name: 'Research', exact: true })).toBeVisible();
  await expect(page.getByText('unconfigured', { exact: false }).first()).toBeVisible();
  await expect(page.getByText(/No external search is attempted/i)).toBeVisible();
  await expectNoHorizontalOverflow(page);

  await page.goto(`/research/${createdBody.research.id}`);
  await expect(page.locator('h1.ae-title')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Report', exact: true })).toBeVisible();
  await expect(page.locator('#research-timeline')).toBeVisible();
  await expect(page.locator('#research-budget')).toBeVisible();
  await expect(page.getByText('No report has been generated')).toHaveCount(0);
  await expectNoHorizontalOverflow(page);

  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(page).toHaveURL(/\/research\/[0-9a-f-]+$/);
  await expect(page.locator('h1.ae-title')).toBeVisible();
  await expectNoHorizontalOverflow(page);
});

test('research monitors keep an auditable discovery log', async ({ page, request }) => {
  const login = await request.post('/api/auth/login', {
    data: { passphrase: 'ae-test-owner-passphrase' },
  });
  expect(login.status()).toBe(201);

  const created = await request.post('/api/research/monitors', {
    data: {
      objective: `Track public project status changes ${Date.now()}.`,
      schedule: { cadence: 'manual' },
    },
  });
  expect(created.status()).toBe(201);
  const createdBody = (await created.json()) as {
    monitor: { id: string; status: string; cadence: string; scheduleId: string | null };
  };
  expect(createdBody.monitor.status).toBe('active');
  expect(createdBody.monitor.cadence).toBe('manual');
  expect(createdBody.monitor.scheduleId).toBeNull();

  const list = await request.get('/api/research/monitors');
  expect(list.status()).toBe(200);
  const listBody = (await list.json()) as {
    items: { id: string }[];
    status: { total: number; active: number };
  };
  expect(listBody.items.some((item) => item.id === createdBody.monitor.id)).toBe(true);
  expect(listBody.status.total).toBeGreaterThan(0);

  const run = await request.post(`/api/research/monitors/${createdBody.monitor.id}/run`);
  expect(run.status()).toBe(202);
  const runBody = (await run.json()) as {
    run: { status: string; changeSummary: string; researchId: string | null };
    monitor: { lastRunAt: string | null };
  };
  expect(['completed', 'blocked', 'failed']).toContain(runBody.run.status);
  expect(runBody.run.changeSummary.length).toBeGreaterThan(0);
  expect(runBody.monitor.lastRunAt).not.toBeNull();

  const discoveries = await request.get(
    `/api/research/monitors/${createdBody.monitor.id}/discoveries`,
  );
  expect(discoveries.status()).toBe(200);
  const discoveryBody = (await discoveries.json()) as {
    discoveries: unknown[];
    runs: unknown[];
  };
  expect(discoveryBody.runs).toHaveLength(1);
  expect(Array.isArray(discoveryBody.discoveries)).toBe(true);

  await signIn(page);
  await page.goto(`/research/monitors/${createdBody.monitor.id}`);
  await expect(page.locator('h1.ae-title')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Discovery log', exact: true })).toBeVisible();
  await expectNoHorizontalOverflow(page);

  const archived = await request.delete(`/api/research/monitors/${createdBody.monitor.id}`);
  expect(archived.status()).toBe(200);
});
