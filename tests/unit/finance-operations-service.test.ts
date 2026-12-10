// @vitest-environment node
import type { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { openDatabase, runMigrations } from '@/lib/db';
import { getActionDefinition } from '@/lib/modules/business-execution';
import {
  createBusinessOperationsRepository,
  createBusinessOperationsService,
  type BusinessOperationsService,
} from '@/lib/modules/business-operations';
import { createPlanningService, createSqlitePlanRepository } from '@/lib/modules/planning';
import type { WaterflowBus } from '@/lib/modules/waterflow/bus';

const OWNER = 'owner-finance-test';
const OTHER = 'other-finance-test';
const NOW = '2026-12-08T10:00:00.000Z';

let db: DatabaseSync;
let service: BusinessOperationsService;
let repository: ReturnType<typeof createBusinessOperationsRepository>;

const bus = { publish: () => Promise.resolve(undefined) } as unknown as WaterflowBus;

beforeEach(() => {
  db = openDatabase(':memory:');
  runMigrations(db);
  repository = createBusinessOperationsRepository({ db, now: () => NOW });
  const planningRepository = createSqlitePlanRepository({ db, now: () => NOW });
  const planning = createPlanningService({
    repository: planningRepository,
    bus,
    now: () => new Date(NOW),
  });
  service = createBusinessOperationsService({
    repository,
    planningRepository,
    planning,
    bus,
    jobs: {
      listSchedules: () => Promise.resolve([]),
      createSchedule: () => Promise.resolve({ id: 'schedule-test' }) as never,
    },
    now: () => new Date(NOW),
  });
});

afterEach(() => {
  db.close();
});

async function organisation() {
  return service.createOrganisation(OWNER, {
    name: 'A E Finance Labs',
    industry: 'Software',
    country: 'Nigeria',
    currency: 'NGN',
    stage: 'solo',
    objectives: ['Keep financial records honest'],
  });
}

async function issuedInvoice(orgId: string, recipient = 'billing@example.com') {
  const invoice = await service.createInvoice(OWNER, orgId, {
    documentType: 'invoice',
    issueOn: '2026-12-01',
    dueOn: '2026-12-15',
    currency: 'NGN',
    recipient,
    lines: [
      {
        description: 'Implementation',
        quantity: 2,
        unitAmountMinor: 50_000,
        taxRateBps: 750,
      },
    ],
  });
  const approved = await service.authoriseInvoiceDispatch(
    OWNER,
    {
      invoiceId: invoice.id,
      version: invoice.version,
      payloadHash: invoice.payloadHash,
      recipient,
    },
    'execution-finance-test',
  );
  return approved;
}

describe('enterprise financial operations', () => {
  it('exposes every finance-changing action as approval-gated and high risk', () => {
    for (const capabilityId of [
      'finance.invoice.dispatch',
      'finance.credit_note.apply',
      'finance.budget.revise',
      'finance.settlement.verify',
    ]) {
      const definition = getActionDefinition(capabilityId);
      expect(definition, capabilityId).not.toBeNull();
      expect(definition?.approvalRequired, capabilityId).toBe(true);
      expect(definition?.risk, capabilityId).toBe('high');
    }
  });

  it('computes recorded cash flow without inventing a bank balance', async () => {
    const org = await organisation();
    await service.createFinancialEntry(OWNER, org.id, {
      kind: 'revenue',
      category: 'Consulting',
      amountMinor: 100_000,
      currency: 'NGN',
      occurredOn: '2026-12-02',
    });
    await service.createFinancialEntry(OWNER, org.id, {
      kind: 'expense',
      category: 'Software',
      amountMinor: 40_000,
      currency: 'NGN',
      occurredOn: '2026-12-03',
    });
    const invoice = await issuedInvoice(org.id);
    await service.recordInvoicePayment(OWNER, invoice.id, {
      amountMinor: 20_000,
      paidOn: '2026-12-05',
      method: 'bank transfer',
      idempotencyKey: 'payment-cash-flow',
    });
    await service.createRecurringCost(OWNER, org.id, {
      vendor: 'Cloud provider',
      category: 'Hosting',
      expectedAmountMinor: 15_000,
      currency: 'NGN',
      frequency: 'monthly',
      nextDueOn: '2026-12-20',
    });
    const report = await service.cashFlow(OWNER, org.id, {
      periodStart: '2026-12-01',
      periodEnd: '2026-12-31',
    });
    expect(report.recordedInflowsMinor).toBe(100_000);
    expect(report.recordedOutflowsMinor).toBe(40_000);
    expect(report.netRecordedMovementMinor).toBe(60_000);
    expect(report.outstandingReceivablesMinor).toBe(87_500);
    expect(report.upcomingExpectedExpensesMinor).toBe(15_000);
    expect(report.openingBalanceMinor).toBeNull();
    expect(report.closingBalanceMinor).toBeNull();
    expect(report.limitations.join(' ')).toContain('bank');
  });

  it('creates, approves, pays and credits an invoice with version and payload binding', async () => {
    const org = await organisation();
    const invoice = await service.createInvoice(OWNER, org.id, {
      documentType: 'invoice',
      issueOn: '2026-12-01',
      dueOn: '2026-12-15',
      currency: 'NGN',
      recipient: 'billing@example.com',
      idempotencyKey: 'invoice-create-1',
      lines: [
        { description: 'Implementation', quantity: 2, unitAmountMinor: 50_000, taxRateBps: 750 },
      ],
    });
    expect(invoice.subtotalMinor).toBe(100_000);
    expect(invoice.taxMinor).toBe(7_500);
    expect(invoice.totalMinor).toBe(107_500);
    expect(invoice.status).toBe('draft');
    await expect(
      service.recordInvoicePayment(OWNER, invoice.id, {
        amountMinor: 10_000,
        paidOn: '2026-12-05',
        idempotencyKey: 'payment-before-dispatch',
      }),
    ).rejects.toThrow(/current state/i);
    await expect(
      service.authoriseInvoiceDispatch(
        OWNER,
        {
          invoiceId: invoice.id,
          version: invoice.version,
          payloadHash: 'a'.repeat(64),
          recipient: 'billing@example.com',
        },
        'execution-stale',
      ),
    ).rejects.toThrow(/payload changed/i);
    const approved = await service.authoriseInvoiceDispatch(
      OWNER,
      {
        invoiceId: invoice.id,
        version: invoice.version,
        payloadHash: invoice.payloadHash,
        recipient: 'billing@example.com',
      },
      'execution-dispatch',
    );
    expect(approved.status).toBe('approved_for_dispatch');
    expect(approved.sentAt).toBeNull();
    const paid = await service.recordInvoicePayment(OWNER, invoice.id, {
      amountMinor: 50_000,
      paidOn: '2026-12-06',
      method: 'bank transfer',
      idempotencyKey: 'payment-partial-1',
    });
    expect(paid.status).toBe('partially_paid');
    expect(paid.balanceMinor).toBe(57_500);
    const duplicate = await service.recordInvoicePayment(OWNER, invoice.id, {
      amountMinor: 50_000,
      paidOn: '2026-12-06',
      method: 'bank transfer',
      idempotencyKey: 'payment-partial-1',
    });
    expect(duplicate.balanceMinor).toBe(57_500);
    const note = await service.createCreditNote(OWNER, invoice.id, {
      amountMinor: 7_500,
      reason: 'Tax adjustment',
    });
    const applied = await service.applyCreditNote(
      OWNER,
      note.id,
      note.version,
      note.payloadHash,
      'execution-credit-note',
    );
    expect(applied.status).toBe('applied');
    const refreshed = await service.getInvoice(OWNER, invoice.id);
    expect(refreshed?.creditedMinor).toBe(7_500);
    expect(refreshed?.balanceMinor).toBe(50_000);
    expect(await service.getInvoice(OTHER, invoice.id)).toBeNull();
  });

  it('applies a proposed budget revision only at the approved version', async () => {
    const org = await organisation();
    const budget = await service.createBudget(OWNER, org.id, {
      name: 'Operating plan',
      periodStart: '2026-12-01',
      periodEnd: '2026-12-31',
      currency: 'NGN',
      thresholdPercent: 60,
      lines: [{ category: 'Software', plannedMinor: 100_000 }],
    });
    const revision = await service.proposeBudgetRevision(OWNER, budget.id, {
      reason: 'Increase hosting allowance',
      thresholdPercent: 70,
      lines: [
        { category: 'Software', plannedMinor: 80_000 },
        { category: 'Hosting', plannedMinor: 40_000 },
      ],
    });
    expect(revision.status).toBe('proposed');
    expect(revision.version).toBe(2);
    await expect(
      service.applyBudgetRevision(
        OWNER,
        revision.id,
        revision.version,
        'b'.repeat(64),
        'execution-budget-stale',
      ),
    ).rejects.toThrow(/payload changed/i);
    const applied = await service.applyBudgetRevision(
      OWNER,
      revision.id,
      revision.version,
      revision.payloadHash,
      'execution-budget',
    );
    expect(applied.status).toBe('approved');
    const refreshed = await service.getBudget(OWNER, budget.id);
    expect(refreshed?.version).toBe(2);
    expect(refreshed?.lines).toHaveLength(2);
    expect(refreshed?.thresholdPercent).toBe(70);
  });

  it('warns on a budget threshold using recorded expenses only', async () => {
    const org = await organisation();
    const budget = await service.createBudget(OWNER, org.id, {
      name: 'Marketing plan',
      periodStart: '2026-12-01',
      periodEnd: '2026-12-31',
      currency: 'NGN',
      thresholdPercent: 80,
      lines: [{ category: 'Marketing', plannedMinor: 100_000 }],
    });
    await service.createFinancialEntry(OWNER, org.id, {
      kind: 'expense',
      budgetId: budget.id,
      category: 'Marketing',
      amountMinor: 85_000,
      currency: 'NGN',
      occurredOn: '2026-12-04',
    });
    const overview = await service.financeOverview(OWNER, org.id, {
      periodStart: '2026-12-01',
      periodEnd: '2026-12-31',
    });
    const summary = overview.budgets.find((entry) => entry.budget.id === budget.id);
    expect(summary?.threshold.state).toBe('warning');
    expect(summary?.threshold.percentUsed).toBe(85);
    expect(summary?.threshold.detail).toContain('not confirmed overspending');
  });

  it('generates a conservative forecast only with enough recorded history', async () => {
    const org = await organisation();
    await expect(service.generateForecast(OWNER, org.id, 3)).rejects.toThrow(/three months/i);
    for (const month of ['2026-09', '2026-10', '2026-11']) {
      await service.createFinancialEntry(OWNER, org.id, {
        kind: 'revenue',
        category: 'Consulting',
        amountMinor: 100_000,
        currency: 'NGN',
        occurredOn: `${month}-10`,
      });
      await service.createFinancialEntry(OWNER, org.id, {
        kind: 'expense',
        category: 'Software',
        amountMinor: 30_000,
        currency: 'NGN',
        occurredOn: `${month}-11`,
      });
    }
    const forecast = await service.generateForecast(OWNER, org.id, 3);
    expect(forecast.confidence).toBe('medium');
    expect(forecast.scenarios.map((scenario) => scenario.name)).toEqual([
      'conservative',
      'base',
      'optimistic',
    ]);
    expect(forecast.scenarios[0]?.revenueMinor).toBe(300_000);
    expect(forecast.scenarios[0]?.expenseMinor).toBe(90_000);
    expect(forecast.dataEnd).toBe('2026-11-11');
    expect(forecast.warnings.join(' ')).toContain('not financial advice');
  });

  it('matches recurring costs to recorded expenses without initiating payment', async () => {
    const org = await organisation();
    const entry = await service.createFinancialEntry(OWNER, org.id, {
      kind: 'expense',
      category: 'Hosting',
      vendor: 'Cloud provider',
      amountMinor: 15_500,
      currency: 'NGN',
      occurredOn: '2026-12-05',
    });
    const cost = await service.createRecurringCost(OWNER, org.id, {
      vendor: 'Cloud provider',
      category: 'Hosting',
      expectedAmountMinor: 15_000,
      currency: 'NGN',
      frequency: 'monthly',
      nextDueOn: '2026-12-20',
    });
    await expect(service.matchRecurringCost(OWNER, cost.id, entry.id)).resolves.toMatchObject({
      matchedEntryId: entry.id,
      actualAmountMinor: 15_500,
      varianceMinor: 500,
    });
    const verified = await service.verifyFinancialEntry(OWNER, entry.id, 'receipt-2026-12-05');
    expect(verified.verification).toBe('verified');
    expect(verified.provenance).toBe('verified');
    expect(verified.amountMinor).toBe(15_500);
    const audit = await repository.listFinanceAudit(OWNER, org.id);
    expect(audit.some((event) => event.action === 'finance.recurring_cost.matched')).toBe(true);
    expect(audit.some((event) => event.action === 'finance.transaction.verified')).toBe(true);
  });

  it('rejects impossible calendar dates before storing finance records', async () => {
    const org = await organisation();
    await expect(
      service.createFinancialEntry(OWNER, org.id, {
        kind: 'expense',
        category: 'Software',
        amountMinor: 1_000,
        currency: 'NGN',
        occurredOn: '2026-02-30',
      }),
    ).rejects.toThrow(/calendar date/i);
    await expect(
      service.createInvoice(OWNER, org.id, {
        documentType: 'invoice',
        issueOn: '2026-12-01',
        dueOn: '2026-13-01',
        currency: 'NGN',
        recipient: 'billing@example.com',
        lines: [{ description: 'Implementation', quantity: 1, unitAmountMinor: 1_000 }],
      }),
    ).rejects.toThrow(/calendar date/i);
    await expect(
      service.createBudget(OWNER, org.id, {
        name: 'Invalid period',
        periodStart: '2026-12-01',
        periodEnd: '2026-11-31',
        currency: 'NGN',
        thresholdPercent: 80,
        lines: [{ category: 'Software', plannedMinor: 1_000 }],
      }),
    ).rejects.toThrow(/calendar date/i);
  });

  it('advances a recurring reminder after delivery and clamps month ends', async () => {
    const org = await organisation();
    const monthly = await service.createRecurringCost(OWNER, org.id, {
      vendor: 'Cloud provider',
      category: 'Hosting',
      expectedAmountMinor: 15_000,
      currency: 'NGN',
      frequency: 'monthly',
      nextDueOn: '2026-01-31',
    });
    const advanced = await service.advanceRecurringCostReminder(OWNER, monthly.id, '2026-01-31');
    expect(advanced.nextDueOn).toBe('2026-02-28');
    expect(advanced.version).toBe(2);

    const repeated = await service.advanceRecurringCostReminder(OWNER, monthly.id, '2026-01-31');
    expect(repeated.nextDueOn).toBe('2026-02-28');
    expect(repeated.version).toBe(2);

    const audit = await repository.listFinanceAudit(OWNER, org.id);
    expect(audit.some((event) => event.action === 'finance.recurring_cost.reminder_advanced')).toBe(
      true,
    );
  });

  it('generates and exports a formula-safe finance report with provenance', async () => {
    const org = await organisation();
    await service.createFinancialEntry(OWNER, org.id, {
      kind: 'revenue',
      category: '=SUM(A1:A2)',
      amountMinor: 125_000,
      currency: 'NGN',
      occurredOn: '2026-12-02',
    });
    const report = await service.generateFinanceReport(OWNER, org.id, 'revenue_expense', {
      periodStart: '2026-12-01',
      periodEnd: '2026-12-31',
    });
    expect(report.kind).toBe('revenue_expense');
    expect(report.rows[0]?.category).toBe('=SUM(A1:A2)');
    const exported = await service.exportFinanceReportCsv(OWNER, report.id);
    expect(exported.csv).toContain("'=SUM(A1:A2)");
    expect(exported.csv).toContain('owner-recorded management data; not audited');
    expect(exported.hash).toHaveLength(64);
    const audit = await repository.listFinanceAudit(OWNER, org.id);
    expect(audit.some((event) => event.action === 'finance.report.exported')).toBe(true);
  });
});
