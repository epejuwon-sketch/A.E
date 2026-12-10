import { createHash } from 'node:crypto';

import { ValidationError } from '@/lib/platform/errors';

import type {
  BudgetSummary,
  BudgetThresholdState,
  BusinessOrganisationRecord,
  CrmContactRecord,
  FinanceCashFlowReport,
  FinanceForecastRecord,
  FinanceInvoiceRecord,
  FinancePeriodQuery,
  FinanceRecurringCostRecord,
  FinanceRecurringCostSummary,
  FinanceRevenueIntelligence,
  FinancialEntryRecord,
} from './types';

export function sha256(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

export function assertDay(value: string | null | undefined, label: string): string {
  if (typeof value !== 'string') {
    throw new ValidationError(`${label} is required.`);
  }
  const normalized = day(value);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(normalized)) {
    throw new ValidationError(`${label} must use the YYYY-MM-DD date format.`);
  }
  const parsed = new Date(`${normalized}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== normalized) {
    throw new ValidationError(`${label} is not a valid calendar date.`);
  }
  return normalized;
}

export function day(value: string): string {
  return value.slice(0, 10);
}

export function addDays(value: string, days: number): string {
  const date = new Date(`${day(value)}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function addMonths(value: string, months: number): string {
  const date = new Date(`${day(value)}T00:00:00.000Z`);
  const originalDay = date.getUTCDate();
  const target = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + months, 1));
  const lastDay = new Date(
    Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0),
  ).getUTCDate();
  target.setUTCDate(Math.min(originalDay, lastDay));
  return target.toISOString().slice(0, 10);
}

export function monthKey(value: string): string {
  return value.slice(0, 7);
}

export function monthKeys(start: string, end: string): string[] {
  const keys: string[] = [];
  let cursor = `${monthKey(start)}-01`;
  const limit = `${monthKey(end)}-01`;
  while (cursor <= limit && keys.length < 240) {
    keys.push(monthKey(cursor));
    cursor = addMonths(cursor, 1);
  }
  return keys;
}

export function previousPeriod(start: string, end: string): { start: string; end: string } {
  const startDate = new Date(`${day(start)}T00:00:00.000Z`);
  const endDate = new Date(`${day(end)}T00:00:00.000Z`);
  const days = Math.max(1, Math.round((endDate.getTime() - startDate.getTime()) / 86_400_000) + 1);
  const previousEnd = addDays(start, -1);
  return { start: addDays(previousEnd, -(days - 1)), end: previousEnd };
}

export function inPeriod(value: string, start: string, end: string): boolean {
  const target = day(value);
  return target >= day(start) && target <= day(end);
}

export function csvCell(value: string | number | null): string {
  if (value === null) return '';
  let text = String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

export function csv(rows: Array<Record<string, string | number | null>>): string {
  if (rows.length === 0) return '';
  const headers = Object.keys(rows[0] ?? {});
  return [
    headers.map(csvCell).join(','),
    ...rows.map((row) => headers.map((header) => csvCell(row[header] ?? null)).join(',')),
  ].join('\r\n');
}

export function invoiceHash(invoice: {
  documentType: string;
  number: string;
  issueOn: string;
  dueOn: string;
  currency: string;
  totalMinor: number;
  recipient: string | null;
  lines: Array<{
    description: string;
    quantity: number;
    unitAmountMinor: number;
    taxRateBps: number;
  }>;
}): string {
  return sha256({
    documentType: invoice.documentType,
    number: invoice.number,
    issueOn: invoice.issueOn,
    dueOn: invoice.dueOn,
    currency: invoice.currency,
    totalMinor: invoice.totalMinor,
    recipient: invoice.recipient,
    lines: invoice.lines.map((line) => ({
      description: line.description,
      quantity: line.quantity,
      unitAmountMinor: line.unitAmountMinor,
      taxRateBps: line.taxRateBps,
    })),
  });
}

export function periodFor(query: Partial<FinancePeriodQuery>, nowIso: string): FinancePeriodQuery {
  const start = query.periodStart
    ? assertDay(query.periodStart, 'Financial period start')
    : `${monthKey(nowIso)}-01`;
  const end = query.periodEnd ? assertDay(query.periodEnd, 'Financial period end') : day(nowIso);
  if (start > end) throw new ValidationError('The period start must not be after the period end.');
  if (query.openingBalanceMinor !== undefined && query.openingBalanceMinor !== null) {
    if (!Number.isInteger(query.openingBalanceMinor) || query.openingBalanceMinor < 0)
      throw new ValidationError(
        'The opening balance must be a non-negative integer in minor units.',
      );
    if (!query.openingBalanceEvidence?.trim())
      throw new ValidationError('An opening balance requires an evidence reference.');
  }
  return {
    periodStart: start,
    periodEnd: end,
    openingBalanceMinor: query.openingBalanceMinor ?? null,
    openingBalanceEvidence: query.openingBalanceEvidence?.trim() || null,
  };
}

export function effectiveInvoiceStatus(
  invoice: FinanceInvoiceRecord,
  nowIso: string,
): FinanceInvoiceRecord['status'] {
  if (['draft', 'void', 'paid'].includes(invoice.status)) return invoice.status;
  if (invoice.balanceMinor <= 0) return 'paid';
  if (day(invoice.dueOn) < day(nowIso)) return 'overdue';
  if (invoice.paidMinor > 0) return 'partially_paid';
  return invoice.status;
}

export function thresholdFor(summary: BudgetSummary): BudgetThresholdState {
  const planned = summary.plannedMinor;
  const actual = summary.actualExpenseMinor;
  const percentUsed = planned > 0 ? Math.round((actual / planned) * 10_000) / 100 : null;
  const threshold = summary.budget.thresholdPercent;
  if (actual > planned) {
    return {
      state: 'overspent',
      percentUsed,
      thresholdPercent: threshold,
      detail:
        'Recorded expenses exceed the approved planned amount. This is confirmed overspending, not a forecast.',
    };
  }
  if (percentUsed !== null && percentUsed >= threshold) {
    return {
      state: 'warning',
      percentUsed,
      thresholdPercent: threshold,
      detail: `Recorded expenses have reached ${percentUsed}% of the approved plan. This is a warning, not confirmed overspending.`,
    };
  }
  return {
    state: 'ok',
    percentUsed,
    thresholdPercent: threshold,
    detail:
      percentUsed === null
        ? 'No planned amount is recorded, so threshold utilisation is unavailable.'
        : `Recorded expenses use ${percentUsed}% of the approved plan.`,
  };
}

export function recurringDueState(
  cost: FinanceRecurringCostRecord,
  nowIso: string,
): FinanceRecurringCostSummary['dueState'] {
  if (cost.status === 'paused') return 'paused';
  if (cost.status === 'cancelled') return 'cancelled';
  const today = day(nowIso);
  if (day(cost.nextDueOn) < today) return 'overdue';
  if (day(cost.nextDueOn) === today) return 'due';
  return 'upcoming';
}

export function recurringSummary(
  cost: FinanceRecurringCostRecord,
  entry: FinancialEntryRecord | null,
  nowIso: string,
): FinanceRecurringCostSummary {
  const actualAmountMinor = entry?.baseAmountMinor ?? null;
  return {
    recurringCost: cost,
    expectedAmountMinor: cost.expectedAmountMinor,
    actualAmountMinor,
    varianceMinor: actualAmountMinor === null ? null : actualAmountMinor - cost.expectedAmountMinor,
    matchedEntryId: entry?.id ?? null,
    matchedOn: entry?.occurredOn ?? cost.lastMatchedOn,
    dueState: recurringDueState(cost, nowIso),
    detail:
      entry === null
        ? 'No actual expense has been matched. The expected amount is a reminder, not a recorded cost.'
        : 'The matched actual expense is a recorded owner entry. It is not a payment confirmation.',
  };
}

export function buildCashFlow(input: {
  organisation: BusinessOrganisationRecord;
  query: FinancePeriodQuery;
  entries: FinancialEntryRecord[];
  invoices: FinanceInvoiceRecord[];
  recurringCosts: FinanceRecurringCostRecord[];
  nowIso: string;
}): FinanceCashFlowReport {
  const { organisation, query, entries, invoices, recurringCosts, nowIso } = input;
  const current = entries.filter((entry) =>
    inPeriod(entry.occurredOn, query.periodStart, query.periodEnd),
  );
  const previousRange = previousPeriod(query.periodStart, query.periodEnd);
  const previousEntries = entries.filter((entry) =>
    inPeriod(entry.occurredOn, previousRange.start, previousRange.end),
  );
  const sum = (rows: FinancialEntryRecord[], kind: 'revenue' | 'expense') =>
    rows
      .filter((entry) => entry.kind === kind)
      .reduce((total, entry) => total + entry.baseAmountMinor, 0);
  const inflows = sum(current, 'revenue');
  const outflows = sum(current, 'expense');
  const previousInflows = sum(previousEntries, 'revenue');
  const previousOutflows = sum(previousEntries, 'expense');
  const receivables = invoices
    .filter(
      (invoice) =>
        invoice.documentType === 'invoice' &&
        !['draft', 'void'].includes(invoice.status) &&
        invoice.balanceMinor > 0,
    )
    .reduce((total, invoice) => total + invoice.balanceMinor, 0);
  const upcoming = recurringCosts
    .filter(
      (cost) =>
        cost.status === 'active' &&
        day(cost.nextDueOn) >= day(query.periodStart) &&
        day(cost.nextDueOn) <= day(query.periodEnd),
    )
    .reduce((total, cost) => total + cost.expectedAmountMinor, 0);
  const opening = query.openingBalanceMinor ?? null;
  const net = inflows - outflows;
  const closing = opening === null ? null : opening + net;
  const limitations = [
    'Only owner-recorded entries and invoices are included. A E does not read bank balances.',
    'Upcoming recurring costs are expected amounts, not recorded expenses or scheduled payments.',
  ];
  if (opening === null)
    limitations.push(
      'Opening and closing cash balances are unavailable because no evidence-backed opening balance was supplied.',
    );
  if (current.length === 0) limitations.push('No recorded transactions fall inside this period.');
  return {
    organisationId: organisation.id,
    periodStart: query.periodStart,
    periodEnd: query.periodEnd,
    currency: organisation.currency,
    openingBalanceMinor: opening,
    openingBalanceEvidence: query.openingBalanceEvidence ?? null,
    recordedInflowsMinor: inflows,
    recordedOutflowsMinor: outflows,
    netRecordedMovementMinor: net,
    closingBalanceMinor: closing,
    outstandingReceivablesMinor: receivables,
    upcomingExpectedExpensesMinor: upcoming,
    knownObligationsMinor: upcoming,
    projectedClosingBalanceMinor: closing === null ? null : closing + receivables - upcoming,
    previous: {
      periodStart: previousRange.start,
      periodEnd: previousRange.end,
      recordedInflowsMinor: previousInflows,
      recordedOutflowsMinor: previousOutflows,
      netRecordedMovementMinor: previousInflows - previousOutflows,
    },
    provenance: {
      entryCount: current.length,
      invoiceCount: invoices.length,
      recurringCostCount: recurringCosts.length,
      earliestEntryOn:
        entries.length > 0 ? (entries[entries.length - 1]?.occurredOn ?? null) : null,
      latestEntryOn: entries[0]?.occurredOn ?? null,
    },
    limitations,
    generatedAt: nowIso,
  };
}

export function buildRevenueIntelligence(input: {
  organisation: BusinessOrganisationRecord;
  query: FinancePeriodQuery;
  entries: FinancialEntryRecord[];
  invoices: FinanceInvoiceRecord[];
  contacts: CrmContactRecord[];
  recurringCosts: FinanceRecurringCostRecord[];
  nowIso: string;
}): FinanceRevenueIntelligence {
  const { organisation, query, entries, invoices, contacts, recurringCosts, nowIso } = input;
  const current = entries.filter((entry) =>
    inPeriod(entry.occurredOn, query.periodStart, query.periodEnd),
  );
  const revenueEntries = current.filter((entry) => entry.kind === 'revenue');
  const expenseEntries = current.filter((entry) => entry.kind === 'expense');
  const revenue = revenueEntries.reduce((total, entry) => total + entry.baseAmountMinor, 0);
  const expenses = expenseEntries.reduce((total, entry) => total + entry.baseAmountMinor, 0);
  const isCostOfGoods = (entry: FinancialEntryRecord) =>
    /cost of goods|cost_of_goods|cogs|direct cost/i.test(entry.category);
  const cogs = expenseEntries
    .filter(isCostOfGoods)
    .reduce((total, entry) => total + entry.baseAmountMinor, 0);
  const hasCogs = expenseEntries.some(isCostOfGoods);
  const operatingExpense = expenses - cogs;
  const contactsById = new Map(contacts.map((contact) => [contact.id, contact]));
  const customerMap = new Map<
    string,
    { customerId: string | null; name: string; revenueMinor: number }
  >();
  for (const entry of revenueEntries) {
    const key = entry.customerId ?? 'unattributed';
    const name = entry.customerId
      ? (contactsById.get(entry.customerId)?.name ?? 'Unknown customer')
      : 'Unattributed';
    const currentValue = customerMap.get(key) ?? {
      customerId: entry.customerId,
      name,
      revenueMinor: 0,
    };
    currentValue.revenueMinor += entry.baseAmountMinor;
    customerMap.set(key, currentValue);
  }
  const categoryMap = new Map<
    string,
    { category: string; revenueMinor: number; expenseMinor: number }
  >();
  for (const entry of current) {
    const currentValue = categoryMap.get(entry.category) ?? {
      category: entry.category,
      revenueMinor: 0,
      expenseMinor: 0,
    };
    if (entry.kind === 'revenue') currentValue.revenueMinor += entry.baseAmountMinor;
    else currentValue.expenseMinor += entry.baseAmountMinor;
    categoryMap.set(entry.category, currentValue);
  }
  const campaignMap = new Map<
    string,
    { campaignId: string | null; revenueMinor: number; attribution: string }
  >();
  for (const entry of revenueEntries.filter((entry) => entry.campaignId)) {
    const key = entry.campaignId!;
    const currentValue = campaignMap.get(key) ?? {
      campaignId: entry.campaignId,
      revenueMinor: 0,
      attribution: 'owner_recorded_campaign_link',
    };
    currentValue.revenueMinor += entry.baseAmountMinor;
    campaignMap.set(key, currentValue);
  }
  const marketingEntries = expenseEntries.filter((entry) =>
    /marketing|advertis|acquisition|ads?\b/i.test(entry.category),
  );
  const marketingSpend = marketingEntries.reduce(
    (total, entry) => total + entry.baseAmountMinor,
    0,
  );
  const newCustomers = contacts.filter(
    (contact) =>
      contact.kind === 'customer' &&
      inPeriod(contact.createdAt, query.periodStart, query.periodEnd),
  ).length;
  const receivables = invoices
    .filter(
      (invoice) =>
        invoice.documentType === 'invoice' &&
        !['draft', 'void'].includes(invoice.status) &&
        invoice.balanceMinor > 0,
    )
    .reduce((total, invoice) => total + invoice.balanceMinor, 0);
  const months = monthKeys(query.periodStart, query.periodEnd);
  const recurringTrend = months.map((month) => {
    const expected = recurringCosts
      .filter((cost) => cost.status === 'active' && monthKey(cost.nextDueOn) <= month)
      .reduce((total, cost) => total + cost.expectedAmountMinor, 0);
    const matched = recurringCosts.reduce((total, cost) => {
      const entriesForCost = entries.filter(
        (entry) =>
          entry.kind === 'expense' &&
          entry.vendor === cost.vendor &&
          entry.category === cost.category &&
          monthKey(entry.occurredOn) === month,
      );
      return total + entriesForCost.reduce((sum, entry) => sum + entry.baseAmountMinor, 0);
    }, 0);
    return { month, expectedMinor: expected, matchedMinor: matched };
  });
  const limitations = [
    'Revenue is calculated only from owner-recorded financial entries. Leads, opportunities, clicks and impressions are not revenue.',
    'Gross margin is unavailable unless cost-of-goods entries are explicitly recorded.',
    'Customer acquisition cost is unavailable unless marketing spend and at least one new customer record exist in the period.',
    'Campaign-attributed revenue requires an explicit campaign reference on a recorded revenue entry.',
  ];
  if (cogs === 0 && !hasCogs)
    limitations.push('No cost-of-goods entries exist, so gross margin remains null.');
  if (marketingSpend === 0 || newCustomers === 0)
    limitations.push('Customer acquisition cost inputs are incomplete.');
  if (campaignMap.size === 0)
    limitations.push(
      'No recorded revenue entry references a campaign, so campaign-attributed revenue is null.',
    );
  return {
    organisationId: organisation.id,
    periodStart: query.periodStart,
    periodEnd: query.periodEnd,
    currency: organisation.currency,
    recordedRevenueMinor: revenue,
    recordedExpenseMinor: expenses,
    grossMarginMinor: hasCogs ? revenue - cogs : null,
    grossMarginPercent:
      hasCogs && revenue > 0 ? Math.round(((revenue - cogs) / revenue) * 10_000) / 100 : null,
    operatingExpenseMinor: operatingExpense,
    netRecordedMinor: revenue - expenses,
    outstandingReceivablesMinor: receivables,
    byCustomer: [...customerMap.values()].sort((a, b) => b.revenueMinor - a.revenueMinor),
    byCategory: [...categoryMap.values()].sort(
      (a, b) => b.revenueMinor + b.expenseMinor - (a.revenueMinor + a.expenseMinor),
    ),
    byCampaign: [...campaignMap.values()],
    campaignAttributedRevenueMinor:
      campaignMap.size > 0
        ? [...campaignMap.values()].reduce((total, item) => total + item.revenueMinor, 0)
        : null,
    customerAcquisitionCostMinor:
      marketingSpend > 0 && newCustomers > 0 ? Math.round(marketingSpend / newCustomers) : null,
    recurringCostTrend: recurringTrend,
    provenance: {
      entryCount: current.length,
      customerCount: customerMap.size,
      campaignEntryCount: revenueEntries.filter((entry) => entry.campaignId).length,
      marketingEntryCount: marketingEntries.length,
      newCustomerCount: newCustomers,
    },
    limitations,
    generatedAt: nowIso,
  };
}

export function buildForecast(input: {
  ownerId: string;
  organisation: BusinessOrganisationRecord;
  entries: FinancialEntryRecord[];
  horizonMonths: number;
  nowIso: string;
}): FinanceForecastRecord {
  const { ownerId, organisation, entries, horizonMonths, nowIso } = input;
  const historicalEntries = entries.filter(
    (entry) => day(entry.occurredOn) >= addMonths(day(nowIso), -12),
  );
  const months = [...new Set(historicalEntries.map((entry) => monthKey(entry.occurredOn)))].sort();
  if (months.length < 3)
    throw new Error('At least three months of recorded financial entries are required.');
  const historical = months.map((month) => {
    const monthEntries = historicalEntries.filter((entry) => monthKey(entry.occurredOn) === month);
    return {
      month,
      revenueMinor: monthEntries
        .filter((entry) => entry.kind === 'revenue')
        .reduce((total, entry) => total + entry.baseAmountMinor, 0),
      expenseMinor: monthEntries
        .filter((entry) => entry.kind === 'expense')
        .reduce((total, entry) => total + entry.baseAmountMinor, 0),
    };
  });
  const average = (values: number[]) =>
    values.length === 0
      ? 0
      : Math.round(values.reduce((sum, value) => sum + value, 0) / values.length);
  const revenues = historical.map((entry) => entry.revenueMinor);
  const expenses = historical.map((entry) => entry.expenseMinor);
  const baseRevenue = average(revenues);
  const baseExpense = average(expenses);
  const scenarios = [
    {
      name: 'conservative' as const,
      revenueMinor: Math.min(...revenues) * horizonMonths,
      expenseMinor: Math.max(...expenses) * horizonMonths,
      netMinor: Math.min(...revenues) * horizonMonths - Math.max(...expenses) * horizonMonths,
    },
    {
      name: 'base' as const,
      revenueMinor: baseRevenue * horizonMonths,
      expenseMinor: baseExpense * horizonMonths,
      netMinor: (baseRevenue - baseExpense) * horizonMonths,
    },
    {
      name: 'optimistic' as const,
      revenueMinor: Math.max(...revenues) * horizonMonths,
      expenseMinor: Math.min(...expenses) * horizonMonths,
      netMinor: Math.max(...revenues) * horizonMonths - Math.min(...expenses) * horizonMonths,
    },
  ];
  const warnings = [
    'Forecasts use historical owner-recorded entries only. They are not financial advice or guaranteed outcomes.',
  ];
  if (months.length < 6)
    warnings.push('Fewer than six months of history exist, so confidence is limited.');
  if (historicalEntries.length < 12)
    warnings.push('Fewer than twelve recorded entries exist, so averages may be unstable.');
  return {
    id: '',
    ownerId,
    organisationId: organisation.id,
    horizonMonths,
    currency: organisation.currency,
    method:
      'Monthly recorded revenue and expense averages with minimum and maximum scenario bounds.',
    confidence:
      months.length >= 6 && historicalEntries.length >= 12
        ? 'high'
        : months.length >= 3
          ? 'medium'
          : 'low',
    assumptions: [
      'Historical owner-recorded entries represent the operating pattern used for the projection.',
      'No future payments, financing, tax changes or one-off events are assumed.',
      'Foreign-currency entries use their recorded base amount and exchange-rate provenance.',
    ],
    warnings,
    historical,
    scenarios,
    inputEntryCount: historicalEntries.length,
    dataStart: `${months[0]}-01`,
    dataEnd: day(historicalEntries[0]?.occurredOn ?? `${months[months.length - 1]}-01`),
    generatedAt: nowIso,
  };
}
