import { expect, test } from '@playwright/test';

import { expectNoHorizontalOverflow, signIn } from './helpers';

test('planning classifies requests and reports the missing provider honestly', async ({
  request,
}) => {
  const login = await request.post('/api/auth/login', {
    data: { passphrase: 'ae-test-owner-passphrase' },
  });
  expect(login.status()).toBe(201);

  const created = await request.post('/api/conversations', {
    data: { title: 'Planning API conversation' },
  });
  expect(created.status()).toBe(201);
  const { conversation } = (await created.json()) as { conversation: { id: string } };

  const simple = await request.post('/api/plans', {
    data: {
      request: 'What is a reversible computation?',
      conversationId: conversation.id,
    },
  });
  expect(simple.status()).toBe(200);
  const simpleBody = (await simple.json()) as {
    requiresPlan: boolean;
    plan: unknown;
    understanding: { kind: string };
  };
  expect(simpleBody.requiresPlan).toBe(false);
  expect(simpleBody.plan).toBeNull();
  expect(simpleBody.understanding.kind).toBe('question');

  const complex = await request.post('/api/plans', {
    data: {
      request: 'Research three options for a project and then write a comparison report.',
      conversationId: conversation.id,
    },
  });
  expect(complex.status()).toBe(200);
  const complexBody = (await complex.json()) as {
    plan: unknown;
    planningBlocked: { code: string; detail: string } | null;
  };
  expect(complexBody.plan).toBeNull();
  expect(complexBody.planningBlocked?.code).toBe('provider_unconfigured');
  expect(complexBody.planningBlocked?.detail).toMatch(/GEMINI_API_KEY/);

  const plans = await request.get(`/api/plans?conversationId=${conversation.id}`);
  expect(plans.status()).toBe(200);
  const plansBody = (await plans.json()) as { items: unknown[] };
  expect(plansBody.items).toHaveLength(0);

  const invalid = await request.post('/api/plans', { data: { request: 42 } });
  expect(invalid.status()).toBe(422);
});

test('the chat Plan action stays disabled while Gemini is unconfigured', async ({ page }) => {
  await signIn(page);
  const created = await page.request.post('/api/conversations', {
    data: { title: 'Planning UI conversation' },
  });
  expect(created.status()).toBe(201);
  const { conversation } = (await created.json()) as { conversation: { id: string } };

  await page.goto(`/chat/${conversation.id}`);
  await expect(page.getByLabel('Message A E')).toBeDisabled();
  await expect(
    page.getByRole('button', { name: 'Create a plan from this request' }),
  ).toBeDisabled();
  await expect(page.getByText(/Assistant replies require a verified connection/i)).toBeVisible();
  await expectNoHorizontalOverflow(page);
});
