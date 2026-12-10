# Financial operations

Finance is part of Business Operations. It is owner-scoped, organisation-scoped and deliberately
limited to records the owner enters. A E does not connect to a bank, read a bank balance, initiate a
payment, send an invoice or produce audited financial statements.

The workspace is the **Finance** tab on `/business-operations`. API routes live under
`/api/business-operations/finance`. Approval-gated actions run through
`src/lib/modules/business-execution`.

## Permissions

Reads require `finance.read`; writes require `finance.write`. The service checks organisation
membership and permission again after the route authenticates the owner session. A non-member
cannot infer whether an invoice or budget exists.

## Ledger

Manual income and expense entries are balanced double-entry records. Each entry stores:

- kind, category, amount in integer minor units and ISO currency;
- occurrence date, optional due date and optional settlement date;
- an idempotency key where supplied;
- verification state. An owner-recorded entry stays visibly unverified until the owner records
  verification evidence.

Entries drive cash-flow, budget utilisation, forecasts and revenue intelligence. They are management
data, not a bank statement. A cancelled or unverified record is never silently treated as cash.

## Invoices and quotes

Invoices and quotes share the same immutable line model:

- 1–100 lines, integer quantities, non-negative unit amounts and tax rates of 0–10000 basis points;
- subtotal, tax and total computed on the server in minor units;
- issue and due dates validated as real `YYYY-MM-DD` calendar dates;
- an immutable payload hash and a monotonically increasing version;
- draft, approved-for-dispatch, paid, credited, cancelled and overdue states derived from the
  recorded payments, credit notes and due date.

Creating an invoice does not create a ledger entry or mark revenue as verified. Recording a payment
is an explicit owner action; it updates the invoice paid and balance amounts, cannot exceed the
outstanding total and carries its own idempotency key. Credit notes are versioned; applying one
requires an approved execution. Ledger entries remain a separate, owner-recorded source.

Requesting dispatch creates a `finance.invoice.dispatch` execution bound to the invoice id, version,
payload hash and recipient. The finance UI stops there. Approval applies the dispatch-approved state;
A E still does not send the invoice.

## Budgets, revisions and forecast

Budgets are organisation-, project- or campaign-scoped. Each budget has a period, currency threshold
and line categories. Consumption compares recorded expenses with planned amounts; a missing source
is reported as unavailable, not as zero.

A budget revision is proposed with a reason and line changes, then applied only through the
`finance.budget.revise` execution with the exact revision id, version and payload hash. The previous
approved revision remains in history.

Forecasts use recorded entries and recurring costs. A forecast is a scenario projection, not a
guarantee, and the UI labels it accordingly.

## Recurring costs

Recurring costs store vendor, category, expected amount, currency, frequency (weekly, monthly,
quarterly or annual), next due date, optional schedule id and last matched expense.

- Creating one attempts to schedule a reminder job (`finance.recurring_cost.due`,
  `scheduler.createSchedule`). The record exposes a schedule id only when scheduling succeeds; a
  scheduler failure does not roll back the cost record.
- The job notifies the owner and advances the next due date only after delivery. It records
  `paymentInitiated: false`; it never pays the vendor.
- Month-end recurrence clamps to the last valid day. A 31 January monthly cost advances to 28
  February, not 3 March.
- An owner can match a recorded expense to a recurring cost. Matching keeps the evidence and does not
  create a second ledger entry.

## Revenue intelligence and reports

Revenue intelligence summarises recorded revenue, recurring costs, budget utilisation and
concentration. It does not claim external market data or bank evidence.

Reports and CSV exports carry an explicit provenance line: owner-recorded management data; not
audited. Spreadsheet formulas are neutralised and XML is escaped before download.

## Audit and approvals

Migration 35 adds `finance_invoices`, `finance_invoice_lines`, `finance_invoice_payments`,
`finance_credit_notes`, `finance_recurring_costs`, `business_budget_revisions`, `finance_forecasts`
and `finance_audit_events`, plus budget scope, version and threshold columns.

Finance audit events record invoice, payment, credit-note, budget, verification, dispatch and
settlement actions. Execution approvals remain in the business-execution tables and are linked by
execution id rather than duplicated.

The UI rule is strict: it may create an approval request, but it must not start an execution that is
still awaiting approval. The E2E finance suite verifies that an invoice dispatch request leaves the
execution in `awaiting_approval`.

## Tests

```bash
npx vitest run tests/unit/finance-operations-service.test.ts
npx playwright test tests/e2e/finance-operations.spec.ts --project=iphone-xr
```

The unit suite covers balanced ledger entries, idempotency, invoice totals, payment bounds, credit
notes, budgets, forecast provenance, formula-safe CSV exports, impossible calendar dates, recurring
month-end advancement, and owner isolation. The E2E suite covers the finance tab, responsive
overflow, report export and the approval-only dispatch path.
