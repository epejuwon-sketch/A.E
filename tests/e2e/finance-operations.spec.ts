import { expect, test } from '@playwright/test';

import { expectNoHorizontalOverflow, signIn } from './helpers';

test('financial operations stay approval-gated, honest and responsive', async ({ page }) => {
  await signIn(page);
  const origin = new URL(page.url()).origin;
  const post = (path: string, options: { data?: unknown } = {}) =>
    page.request.post(path, { ...options, headers: { origin } });
  const patch = (path: string, options: { data?: unknown } = {}) =>
    page.request.patch(path, { ...options, headers: { origin } });

  const overviewResponse = await page.request.get('/api/business-operations/overview');
  expect(overviewResponse.ok()).toBe(true);
  const overview = (await overviewResponse.json()) as {
    overview: { organisation: { id: string } | null };
  };
  let organisationId = overview.overview.organisation?.id;
  if (!organisationId) {
    const created = await post('/api/business-operations/organisations', {
      data: {
        name: `Finance operations ${test.info().project.name}`,
        industry: 'Software',
        country: 'Nigeria',
        currency: 'NGN',
        stage: 'solo',
        objectives: ['Keep financial records honest'],
      },
    });
    expect(created.status()).toBe(201);
    organisationId = ((await created.json()) as { organisation: { id: string } }).organisation.id;
  }

  const settingsResponse = await page.request.get(
    `/api/business-execution/settings?organisationId=${organisationId}`,
  );
  expect(settingsResponse.ok()).toBe(true);
  const settings = (await settingsResponse.json()) as {
    settings: { enabledCapabilities: string[] } | null;
  };
  const enabled = new Set(settings.settings?.enabledCapabilities ?? []);
  enabled.add('finance.invoice.dispatch');
  const saved = await patch('/api/business-execution/settings', {
    data: { organisationId, enabledCapabilities: [...enabled] },
  });
  expect(saved.ok()).toBe(true);

  const invoiceResponse = await post('/api/business-operations/finance', {
    data: {
      action: 'create_invoice',
      organisationId,
      payload: {
        documentType: 'invoice',
        issueOn: '2026-12-01',
        dueOn: '2026-12-15',
        currency: 'NGN',
        recipient: 'billing@example.com',
        paymentTerms: 'Due within 14 days',
        lines: [
          {
            description: 'Implementation',
            quantity: 1,
            unitAmountMinor: 100_000,
            taxRateBps: 750,
          },
        ],
      },
    },
  });
  expect(invoiceResponse.status()).toBe(201);
  const invoice = (
    (await invoiceResponse.json()) as {
      invoice: { id: string; version: number; payloadHash: string; sentAt: string | null };
    }
  ).invoice;
  expect(invoice.sentAt).toBeNull();

  const earlyPayment = await post('/api/business-operations/finance', {
    data: {
      action: 'record_payment',
      organisationId,
      invoiceId: invoice.id,
      payload: {
        amountMinor: 10_000,
        paidOn: '2026-12-02',
        method: 'bank transfer',
        idempotencyKey: `early-${invoice.id}`,
      },
    },
  });
  expect(earlyPayment.status()).toBe(422);

  const executionResponse = await post('/api/business-execution/executions', {
    data: {
      organisationId,
      objective: 'Approve the exact invoice for dispatch without sending it.',
      steps: [
        {
          capabilityId: 'finance.invoice.dispatch',
          input: {
            invoiceId: invoice.id,
            version: invoice.version,
            payloadHash: invoice.payloadHash,
            recipient: 'billing@example.com',
          },
        },
      ],
    },
  });
  expect(executionResponse.status()).toBe(201);
  const execution = (
    (await executionResponse.json()) as {
      execution: { execution: { id: string } };
    }
  ).execution.execution;
  const detailResponse = await page.request.get(
    `/api/business-execution/executions/${execution.id}`,
  );
  expect(detailResponse.ok()).toBe(true);
  const detail = (await detailResponse.json()) as {
    execution: {
      execution: { status: string };
      approvalPlan: { id: string; approvals: Array<{ id: string }> } | null;
    };
  };
  expect(detail.execution.execution.status).toBe('awaiting_approval');
  const planId = detail.execution.approvalPlan?.id;
  const approvalId = detail.execution.approvalPlan?.approvals[0]?.id;
  expect(planId).toBeTruthy();
  expect(approvalId).toBeTruthy();
  const approved = await post(`/api/business-execution/approvals/${planId}/${approvalId}`, {
    data: { decision: 'approved' },
  });
  expect(approved.ok()).toBe(true);
  const started = await post(`/api/business-execution/executions/${execution.id}/start`, {
    data: {},
  });
  expect(started.ok()).toBe(true);
  const tick = await post('/api/jobs/tick');
  expect(tick.ok()).toBe(true);
  const completedResponse = await page.request.get(
    `/api/business-execution/executions/${execution.id}`,
  );
  const completed = (await completedResponse.json()) as {
    execution: {
      execution: { status: string };
      steps: Array<{ verificationStatus: string; result: Record<string, unknown> | null }>;
    };
  };
  expect(completed.execution.execution.status).toBe('completed');
  expect(completed.execution.steps[0]?.verificationStatus).toBe('verified');
  expect(completed.execution.steps[0]?.result?.sent).toBe(false);

  const financeResponse = await page.request.get(
    `/api/business-operations/finance?organisationId=${organisationId}&periodStart=2026-12-01&periodEnd=2026-12-31`,
  );
  expect(financeResponse.ok()).toBe(true);
  const finance = (await financeResponse.json()) as {
    overview: {
      invoices: Array<{ id: string; status: string; sentAt: string | null; balanceMinor: number }>;
      limitations: string[];
    };
  };
  const dispatched = finance.overview.invoices.find((entry) => entry.id === invoice.id);
  expect(dispatched?.status).toBe('approved_for_dispatch');
  expect(dispatched?.sentAt).toBeNull();
  expect(finance.overview.limitations.join(' ')).toContain('bank');

  const paymentResponse = await post('/api/business-operations/finance', {
    data: {
      action: 'record_payment',
      organisationId,
      invoiceId: invoice.id,
      payload: {
        amountMinor: 25_000,
        paidOn: '2026-12-06',
        method: 'bank transfer',
        reference: 'E2E-PAYMENT',
        idempotencyKey: `payment-${invoice.id}`,
      },
    },
  });
  expect(paymentResponse.status()).toBe(201);
  const paidInvoice = (
    (await paymentResponse.json()) as {
      invoice: { status: string; sentAt: string | null; balanceMinor: number };
    }
  ).invoice;
  expect(paidInvoice.status).toBe('partially_paid');
  expect(paidInvoice.sentAt).toBeNull();
  expect(paidInvoice.balanceMinor).toBe(82_500);

  const creditNoteResponse = await post('/api/business-operations/finance', {
    data: {
      action: 'create_credit_note',
      organisationId,
      invoiceId: invoice.id,
      payload: { amountMinor: 2_500, reason: 'Service adjustment' },
    },
  });
  expect(creditNoteResponse.status()).toBe(201);
  const creditNote = (
    (await creditNoteResponse.json()) as { creditNote: { number: string; status: string } }
  ).creditNote;
  expect(creditNote.status).toBe('draft');

  const reportResponse = await post('/api/business-operations/finance', {
    data: {
      action: 'generate_report',
      organisationId,
      payload: {
        kind: 'receivables_ageing',
        periodStart: '2026-12-01',
        periodEnd: '2026-12-31',
      },
    },
  });
  expect(reportResponse.status()).toBe(201);
  const report = ((await reportResponse.json()) as { report: { id: string } }).report;
  const csv = await page.request.get(
    `/api/business-operations/finance/reports/${report.id}/export`,
  );
  expect(csv.ok()).toBe(true);
  expect(csv.headers()['content-type']).toContain('text/csv');
  expect(await csv.text()).toContain('owner-recorded management data; not audited');

  const uiDraftResponse = await post('/api/business-operations/finance', {
    data: {
      action: 'create_invoice',
      organisationId,
      payload: {
        documentType: 'invoice',
        issueOn: '2026-12-01',
        dueOn: '2026-12-15',
        currency: 'NGN',
        recipient: 'ui-approval@example.com',
        lines: [{ description: 'UI approval probe', quantity: 1, unitAmountMinor: 50_000 }],
      },
    },
  });
  expect(uiDraftResponse.status()).toBe(201);
  const uiDraft = ((await uiDraftResponse.json()) as { invoice: { id: string; number: string } })
    .invoice;

  await page.goto('/business-operations', { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Finance', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Financial operations and revenue intelligence' }),
  ).toBeVisible();
  await expect(page.getByText(/does not read bank balances/i).first()).toBeVisible();
  await expect(page.getByText(creditNote.number)).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Request approval to apply' }).first(),
  ).toBeVisible();

  const draftCard = page.locator('.ae-operations__project').filter({ hasText: uiDraft.number });
  await expect(draftCard).toBeVisible();
  await draftCard.getByRole('button', { name: /Request dispatch approval/ }).click();
  await expect(page.getByText(/Dispatch approval requested/)).toBeVisible();
  await expect(page.getByText(/Execution is waiting for owner approval/)).toHaveCount(0);

  const executionOverview = await page.request.get(
    `/api/business-execution/overview?organisationId=${organisationId}`,
  );
  expect(executionOverview.ok()).toBe(true);
  const executionData = (await executionOverview.json()) as {
    overview: {
      executions: Array<{ objective: string; status: string }>;
    };
  };
  const requested = executionData.overview.executions.find((entry) =>
    entry.objective.includes(uiDraft.number),
  );
  expect(requested?.status).toBe('awaiting_approval');

  await expectNoHorizontalOverflow(page);
});
