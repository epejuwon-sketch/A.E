'use client';

import { type FormEvent, useEffect, useState } from 'react';

import { StatusPill } from '@/components/ui/StatusPill';
import { ApiError, api } from '@/lib/client/api';
import { money } from '@/lib/modules/business-operations/catalog';
import type {
  BusinessBudgetRevisionRecord,
  BusinessOrganisationRecord,
  FinanceCreditNoteRecord,
  FinanceForecastRecord,
  FinanceInvoiceRecord,
  FinanceOverview,
  FinanceReportRecord,
} from '@/lib/modules/business-operations/types';

function formData(form: HTMLFormElement): FormData {
  return new FormData(form);
}
function text(form: FormData, key: string): string {
  const value = form.get(key);
  return typeof value === 'string' ? value.trim() : '';
}
function optional(form: FormData, key: string): string | null {
  const value = text(form, key);
  return value || null;
}
function moneyInput(value: string): number {
  return Math.round(Number(value || '0') * 100);
}
function monthStart(): string {
  const now = new Date();
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}-01`;
}
function today(): string {
  return new Date().toISOString().slice(0, 10);
}
function tone(status: string): 'positive' | 'neutral' | 'warning' | 'danger' {
  if (['paid', 'active', 'applied', 'approved'].includes(status)) return 'positive';
  if (['overdue', 'void', 'cancelled'].includes(status)) return 'danger';
  if (['draft', 'partially_paid', 'paused', 'proposed'].includes(status)) return 'warning';
  return 'neutral';
}

export function FinanceWorkspace({
  organisation,
  onChanged,
}: {
  organisation: BusinessOrganisationRecord;
  onChanged?: () => Promise<void> | void;
}) {
  const [finance, setFinance] = useState<FinanceOverview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [periodStart, setPeriodStart] = useState(monthStart());
  const [periodEnd, setPeriodEnd] = useState(today());

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await action();
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : 'The finance operation failed.');
    } finally {
      setBusy(false);
    }
  }

  async function load(start = periodStart, end = periodEnd) {
    await run(async () => {
      const query = new URLSearchParams({
        organisationId: organisation.id,
        periodStart: start,
        periodEnd: end,
      });
      const result = await api.get<{ overview: FinanceOverview }>(
        `/api/business-operations/finance?${query.toString()}`,
      );
      setFinance(result.overview);
    });
  }

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- load once for the initial period
  }, [organisation.id]);

  async function createInvoice(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = formData(form);
    await run(async () => {
      await api.post('/api/business-operations/finance', {
        action: 'create_invoice',
        organisationId: organisation.id,
        payload: {
          documentType: text(values, 'documentType') || 'invoice',
          customerId: optional(values, 'customerId'),
          issueOn: text(values, 'issueOn'),
          dueOn: text(values, 'dueOn'),
          currency: organisation.currency,
          recipient: optional(values, 'recipient'),
          notes: text(values, 'notes'),
          paymentTerms: text(values, 'paymentTerms'),
          lines: [
            {
              description: text(values, 'description'),
              quantity: Number(text(values, 'quantity') || '1'),
              unitAmountMinor: moneyInput(text(values, 'unitAmount')),
              taxRateBps: Math.round(Number(text(values, 'taxRate') || '0') * 100),
            },
          ],
        },
      });
      form.reset();
      await load();
      await onChanged?.();
      setMessage('Draft invoice saved. Nothing was sent and no payment was initiated.');
    });
  }

  async function recordPayment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = formData(form);
    const invoiceId = text(values, 'invoiceId');
    await run(async () => {
      await api.post('/api/business-operations/finance', {
        action: 'record_payment',
        organisationId: organisation.id,
        invoiceId,
        payload: {
          amountMinor: moneyInput(text(values, 'amount')),
          paidOn: text(values, 'paidOn'),
          method: text(values, 'method') || 'manual',
          reference: optional(values, 'reference'),
          idempotencyKey: text(values, 'idempotencyKey'),
        },
      });
      form.reset();
      await load();
      await onChanged?.();
      setMessage('Payment recorded as an unverified owner entry. A E did not move money.');
    });
  }

  async function createCreditNote(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = formData(form);
    const invoiceId = text(values, 'invoiceId');
    await run(async () => {
      await api.post('/api/business-operations/finance', {
        action: 'create_credit_note',
        organisationId: organisation.id,
        invoiceId,
        payload: {
          amountMinor: moneyInput(text(values, 'amount')),
          reason: text(values, 'reason'),
        },
      });
      form.reset();
      await load();
      setMessage('Draft credit note saved. It must be approved before it is applied.');
    });
  }

  async function requestDispatch(invoice: FinanceInvoiceRecord) {
    await run(async () => {
      const created = await api.post<{ execution: { execution: { id: string } } }>(
        '/api/business-execution/executions',
        {
          organisationId: organisation.id,
          objective: `Approve invoice ${invoice.number} for dispatch without sending it.`,
          steps: [
            {
              capabilityId: 'finance.invoice.dispatch',
              input: {
                invoiceId: invoice.id,
                version: invoice.version,
                payloadHash: invoice.payloadHash,
                recipient: invoice.recipient,
              },
            },
          ],
        },
      );
      await api.post(
        `/api/business-execution/executions/${created.execution.execution.id}/start`,
        {},
      );
      setMessage(
        'Dispatch approval requested. The exact invoice version is bound to the approval. A E will not send it.',
      );
    });
  }

  async function requestCreditNoteApplication(note: FinanceCreditNoteRecord) {
    await run(async () => {
      const created = await api.post<{ execution: { execution: { id: string } } }>(
        '/api/business-execution/executions',
        {
          organisationId: organisation.id,
          objective: `Apply credit note ${note.number} to the invoice balance.`,
          steps: [
            {
              capabilityId: 'finance.credit_note.apply',
              input: {
                creditNoteId: note.id,
                version: note.version,
                payloadHash: note.payloadHash,
              },
            },
          ],
        },
      );
      await api.post(
        `/api/business-execution/executions/${created.execution.execution.id}/start`,
        {},
      );
      setMessage(
        'Credit note approval requested. The exact note version is bound to the approval. No money was moved.',
      );
    });
  }

  async function requestBudgetRevisionApplication(revision: BusinessBudgetRevisionRecord) {
    await run(async () => {
      const created = await api.post<{ execution: { execution: { id: string } } }>(
        '/api/business-execution/executions',
        {
          organisationId: organisation.id,
          objective: `Apply budget revision version ${revision.version} to ${revision.budgetId}.`,
          steps: [
            {
              capabilityId: 'finance.budget.revise',
              input: {
                budgetId: revision.budgetId,
                revisionId: revision.id,
                version: revision.version,
                payloadHash: revision.payloadHash,
              },
            },
          ],
        },
      );
      await api.post(
        `/api/business-execution/executions/${created.execution.execution.id}/start`,
        {},
      );
      setMessage('Budget revision approval requested. The exact revision is version-bound.');
    });
  }

  async function proposeRevision(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = formData(form);
    await run(async () => {
      await api.post('/api/business-operations/finance', {
        action: 'propose_budget_revision',
        organisationId: organisation.id,
        budgetId: text(values, 'budgetId'),
        payload: {
          reason: text(values, 'reason'),
          thresholdPercent: Number(text(values, 'thresholdPercent') || '80'),
          lines: text(values, 'lines')
            .split('\n')
            .map((line) => line.split('|').map((part) => part.trim()))
            .filter((parts) => parts[0])
            .map(([category, planned]) => ({
              category,
              plannedMinor: moneyInput(planned ?? '0'),
            })),
        },
      });
      form.reset();
      await load();
      setMessage('Budget revision proposed. It must be approved before it changes the budget.');
    });
  }

  async function createRecurring(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = formData(form);
    await run(async () => {
      await api.post('/api/business-operations/finance', {
        action: 'create_recurring_cost',
        organisationId: organisation.id,
        payload: {
          vendor: text(values, 'vendor'),
          category: text(values, 'category'),
          description: text(values, 'description'),
          expectedAmountMinor: moneyInput(text(values, 'amount')),
          currency: organisation.currency,
          frequency: text(values, 'frequency'),
          nextDueOn: text(values, 'nextDueOn'),
        },
      });
      form.reset();
      await load();
      setMessage('Recurring cost reminder saved. No payment was scheduled.');
    });
  }

  async function setRecurringStatus(recurringCostId: string, status: string) {
    await run(async () => {
      await api.post('/api/business-operations/finance', {
        action: 'update_recurring_status',
        organisationId: organisation.id,
        recurringCostId,
        payload: { status },
      });
      await load();
      setMessage('Recurring cost status updated.');
    });
  }

  async function matchRecurring(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = formData(form);
    await run(async () => {
      await api.post('/api/business-operations/finance', {
        action: 'match_recurring_cost',
        organisationId: organisation.id,
        recurringCostId: text(values, 'recurringCostId'),
        payload: { entryId: text(values, 'entryId') },
      });
      form.reset();
      await load();
      setMessage('Recurring cost matched to a recorded expense.');
    });
  }

  async function generateForecast(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = formData(form);
    await run(async () => {
      const result = await api.post<{ forecast: FinanceForecastRecord }>(
        '/api/business-operations/finance',
        {
          action: 'generate_forecast',
          organisationId: organisation.id,
          payload: { horizonMonths: Number(text(values, 'horizonMonths') || '3') },
        },
      );
      await load();
      setMessage(
        `Forecast generated with ${result.forecast.confidence} confidence. It is a projection, not a guarantee.`,
      );
    });
  }

  async function generateReport(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = formData(form);
    await run(async () => {
      const result = await api.post<{ report: FinanceReportRecord }>(
        '/api/business-operations/finance',
        {
          action: 'generate_report',
          organisationId: organisation.id,
          payload: {
            kind: text(values, 'kind'),
            periodStart,
            periodEnd,
          },
        },
      );
      await load();
      setMessage(`Finance report generated with ${result.report.rows.length} rows.`);
    });
  }

  if (!finance) {
    return (
      <section className="ae-card">
        <div className="ae-card__body">
          <h2 className="ae-section-title">Financial operations</h2>
          {error ? <p className="ae-alert ae-alert--danger">{error}</p> : null}
          <p className="ae-muted">
            {busy ? 'Loading recorded financial data…' : 'Financial data is not loaded yet.'}
          </p>
          <button className="ae-button" type="button" disabled={busy} onClick={() => void load()}>
            Load financial operations
          </button>
        </div>
      </section>
    );
  }

  const invoices = finance.invoices.filter((invoice) => invoice.documentType === 'invoice');
  const entries = finance.entries.filter((entry) => entry.kind === 'expense');

  return (
    <div className="ae-operations__stack">
      {error ? <p className="ae-alert ae-alert--danger">{error}</p> : null}
      {message ? <p className="ae-alert ae-alert--positive">{message}</p> : null}

      <section className="ae-card">
        <div className="ae-card__body">
          <div className="ae-operations__row">
            <div>
              <h2 className="ae-section-title">Financial operations and revenue intelligence</h2>
              <p className="ae-muted">
                Management data only. A E does not read bank balances, initiate payments or send
                invoices.
              </p>
            </div>
            <StatusPill tone="neutral">{finance.currency}</StatusPill>
          </div>
          <form
            className="ae-form ae-form--inline"
            onSubmit={(event) => {
              event.preventDefault();
              void load(periodStart, periodEnd);
            }}
          >
            <label className="ae-field">
              <span className="ae-field__label">Period start</span>
              <input
                className="ae-input"
                type="date"
                value={periodStart}
                onChange={(event) => setPeriodStart(event.target.value)}
              />
            </label>
            <label className="ae-field">
              <span className="ae-field__label">Period end</span>
              <input
                className="ae-input"
                type="date"
                value={periodEnd}
                onChange={(event) => setPeriodEnd(event.target.value)}
              />
            </label>
            <button className="ae-button" type="submit" disabled={busy}>
              Refresh
            </button>
          </form>
          <div className="ae-operations__metrics">
            <div className="ae-operations__metric">
              <span>Recorded revenue</span>
              <strong>{money(finance.revenue.recordedRevenueMinor, finance.currency)}</strong>
            </div>
            <div className="ae-operations__metric">
              <span>Recorded expenses</span>
              <strong>{money(finance.revenue.recordedExpenseMinor, finance.currency)}</strong>
            </div>
            <div className="ae-operations__metric">
              <span>Net recorded</span>
              <strong>{money(finance.revenue.netRecordedMinor, finance.currency)}</strong>
            </div>
            <div className="ae-operations__metric">
              <span>Outstanding receivables</span>
              <strong>
                {money(finance.revenue.outstandingReceivablesMinor, finance.currency)}
              </strong>
            </div>
            <div className="ae-operations__metric">
              <span>Upcoming expected expenses</span>
              <strong>
                {money(finance.cashFlow.upcomingExpectedExpensesMinor, finance.currency)}
              </strong>
            </div>
            <div className="ae-operations__metric">
              <span>Closing cash</span>
              <strong>
                {finance.cashFlow.closingBalanceMinor === null
                  ? 'Unavailable'
                  : money(finance.cashFlow.closingBalanceMinor, finance.currency)}
              </strong>
            </div>
          </div>
          {finance.cashFlow.closingBalanceMinor === null ? (
            <p className="ae-muted">
              Closing cash is unavailable because no evidence-backed opening balance was supplied.
            </p>
          ) : null}
        </div>
      </section>

      <div className="ae-operations__split">
        <section className="ae-card">
          <div className="ae-card__body">
            <h2 className="ae-section-title">Create a draft invoice</h2>
            <p className="ae-muted">
              Invoices start as drafts. Dispatch requires a separate owner approval.
            </p>
            <form className="ae-form" onSubmit={createInvoice}>
              <label className="ae-field">
                <span className="ae-field__label">Document</span>
                <select className="ae-input" name="documentType" defaultValue="invoice">
                  <option value="invoice">Invoice</option>
                  <option value="quote">Quote</option>
                </select>
              </label>
              <label className="ae-field">
                <span className="ae-field__label">Recipient email or name</span>
                <input className="ae-input" name="recipient" maxLength={320} />
              </label>
              <div className="ae-grid ae-grid--two">
                <label className="ae-field">
                  <span className="ae-field__label">Issue date</span>
                  <input className="ae-input" name="issueOn" type="date" required />
                </label>
                <label className="ae-field">
                  <span className="ae-field__label">Due date</span>
                  <input className="ae-input" name="dueOn" type="date" required />
                </label>
              </div>
              <label className="ae-field">
                <span className="ae-field__label">Line description</span>
                <input className="ae-input" name="description" required />
              </label>
              <div className="ae-grid ae-grid--two">
                <label className="ae-field">
                  <span className="ae-field__label">Quantity</span>
                  <input
                    className="ae-input"
                    name="quantity"
                    type="number"
                    min="1"
                    defaultValue="1"
                  />
                </label>
                <label className="ae-field">
                  <span className="ae-field__label">Unit amount ({finance.currency})</span>
                  <input
                    className="ae-input"
                    name="unitAmount"
                    type="number"
                    min="0.01"
                    step="0.01"
                    required
                  />
                </label>
              </div>
              <label className="ae-field">
                <span className="ae-field__label">Tax rate %</span>
                <input
                  className="ae-input"
                  name="taxRate"
                  type="number"
                  min="0"
                  max="100"
                  defaultValue="0"
                />
              </label>
              <label className="ae-field">
                <span className="ae-field__label">Payment terms</span>
                <input className="ae-input" name="paymentTerms" />
              </label>
              <label className="ae-field">
                <span className="ae-field__label">Notes</span>
                <textarea className="ae-input ae-textarea" name="notes" rows={2} />
              </label>
              <button className="ae-button ae-button--primary" type="submit" disabled={busy}>
                Save draft invoice
              </button>
            </form>
          </div>
        </section>

        <section className="ae-card">
          <div className="ae-card__body">
            <h2 className="ae-section-title">Invoices and receivables</h2>
            {invoices.length === 0 ? (
              <p className="ae-muted">No invoice is recorded for this organisation.</p>
            ) : (
              <div className="ae-operations__list">
                {invoices.map((invoice) => (
                  <div className="ae-operations__project" key={invoice.id}>
                    <div className="ae-operations__row">
                      <div>
                        <strong>{invoice.number}</strong>
                        <p className="ae-muted">
                          {invoice.issueOn} to {invoice.dueOn} ·{' '}
                          {invoice.recipient ?? 'No recipient'}
                        </p>
                      </div>
                      <StatusPill tone={tone(invoice.status)}>{invoice.status}</StatusPill>
                    </div>
                    <div className="ae-operations__metrics ae-operations__metrics--compact">
                      <div className="ae-operations__metric">
                        <span>Total</span>
                        <strong>{money(invoice.totalMinor, invoice.currency)}</strong>
                      </div>
                      <div className="ae-operations__metric">
                        <span>Paid</span>
                        <strong>{money(invoice.paidMinor, invoice.currency)}</strong>
                      </div>
                      <div className="ae-operations__metric">
                        <span>Balance</span>
                        <strong>{money(invoice.balanceMinor, invoice.currency)}</strong>
                      </div>
                    </div>
                    {invoice.documentType === 'invoice' &&
                    invoice.recipient &&
                    ['draft', 'approved_for_dispatch'].includes(invoice.status) ? (
                      <button
                        className="ae-button ae-button--small"
                        type="button"
                        disabled={busy}
                        onClick={() => void requestDispatch(invoice)}
                      >
                        Request dispatch approval (does not send)
                      </button>
                    ) : null}
                  </div>
                ))}
              </div>
            )}
            <h3 className="ae-section-title">Record a payment</h3>
            <form className="ae-form" onSubmit={recordPayment}>
              <label className="ae-field">
                <span className="ae-field__label">Invoice</span>
                <select className="ae-input" name="invoiceId" required>
                  <option value="">Select invoice</option>
                  {invoices
                    .filter((invoice) => !['draft', 'void', 'paid'].includes(invoice.status))
                    .map((invoice) => (
                      <option key={invoice.id} value={invoice.id}>
                        {invoice.number} · {money(invoice.balanceMinor, invoice.currency)}
                      </option>
                    ))}
                </select>
              </label>
              <div className="ae-grid ae-grid--two">
                <label className="ae-field">
                  <span className="ae-field__label">Amount ({finance.currency})</span>
                  <input
                    className="ae-input"
                    name="amount"
                    type="number"
                    min="0.01"
                    step="0.01"
                    required
                  />
                </label>
                <label className="ae-field">
                  <span className="ae-field__label">Payment date</span>
                  <input className="ae-input" name="paidOn" type="date" required />
                </label>
              </div>
              <label className="ae-field">
                <span className="ae-field__label">Method</span>
                <input className="ae-input" name="method" defaultValue="bank transfer" />
              </label>
              <label className="ae-field">
                <span className="ae-field__label">Reference</span>
                <input className="ae-input" name="reference" />
              </label>
              <label className="ae-field">
                <span className="ae-field__label">Idempotency key</span>
                <input className="ae-input" name="idempotencyKey" required />
              </label>
              <button className="ae-button" type="submit" disabled={busy}>
                Record payment
              </button>
            </form>
            <h3 className="ae-section-title">Create a credit note</h3>
            <form className="ae-form" onSubmit={createCreditNote}>
              <label className="ae-field">
                <span className="ae-field__label">Invoice</span>
                <select className="ae-input" name="invoiceId" required>
                  <option value="">Select invoice</option>
                  {invoices
                    .filter((invoice) => !['draft', 'void', 'paid'].includes(invoice.status))
                    .map((invoice) => (
                      <option key={invoice.id} value={invoice.id}>
                        {invoice.number} · {money(invoice.balanceMinor, invoice.currency)}
                      </option>
                    ))}
                </select>
              </label>
              <label className="ae-field">
                <span className="ae-field__label">Amount ({finance.currency})</span>
                <input
                  className="ae-input"
                  name="amount"
                  type="number"
                  min="0.01"
                  step="0.01"
                  required
                />
              </label>
              <label className="ae-field">
                <span className="ae-field__label">Reason</span>
                <input className="ae-input" name="reason" required />
              </label>
              <button className="ae-button" type="submit" disabled={busy}>
                Save draft credit note
              </button>
            </form>
            <h3 className="ae-section-title">Credit notes</h3>
            {finance.creditNotes.length === 0 ? (
              <p className="ae-muted">No credit note is recorded.</p>
            ) : (
              <div className="ae-operations__list">
                {finance.creditNotes.map((note) => (
                  <div className="ae-operations__row" key={note.id}>
                    <div>
                      <strong>{note.number}</strong>
                      <p className="ae-muted">
                        {money(note.amountMinor, note.currency)} · {note.reason}
                      </p>
                    </div>
                    <div className="ae-operations__actions">
                      <StatusPill tone={tone(note.status)}>{note.status}</StatusPill>
                      {note.status === 'draft' ? (
                        <button
                          className="ae-button ae-button--small"
                          type="button"
                          disabled={busy}
                          onClick={() => void requestCreditNoteApplication(note)}
                        >
                          Request approval to apply
                        </button>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>

      <div className="ae-operations__split">
        <section className="ae-card">
          <div className="ae-card__body">
            <h2 className="ae-section-title">Recurring costs</h2>
            {finance.recurringCosts.length === 0 ? (
              <p className="ae-muted">No recurring cost reminder is recorded.</p>
            ) : (
              <div className="ae-operations__list">
                {finance.recurringCosts.map((summary) => (
                  <div className="ae-operations__row" key={summary.recurringCost.id}>
                    <div>
                      <strong>{summary.recurringCost.vendor}</strong>
                      <p className="ae-muted">
                        {summary.recurringCost.category} · {summary.recurringCost.frequency} · due{' '}
                        {summary.recurringCost.nextDueOn} · {summary.dueState}
                      </p>
                      <p className="ae-muted">{summary.detail}</p>
                    </div>
                    <div className="ae-operations__actions">
                      <strong>{money(summary.expectedAmountMinor, finance.currency)}</strong>
                      {summary.recurringCost.status === 'active' ? (
                        <button
                          className="ae-button ae-button--small"
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void setRecurringStatus(summary.recurringCost.id, 'paused')
                          }
                        >
                          Pause
                        </button>
                      ) : summary.recurringCost.status === 'paused' ? (
                        <button
                          className="ae-button ae-button--small"
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void setRecurringStatus(summary.recurringCost.id, 'active')
                          }
                        >
                          Resume
                        </button>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            )}
            <h3 className="ae-section-title">Add a recurring cost reminder</h3>
            <form className="ae-form" onSubmit={createRecurring}>
              <label className="ae-field">
                <span className="ae-field__label">Vendor</span>
                <input className="ae-input" name="vendor" required />
              </label>
              <label className="ae-field">
                <span className="ae-field__label">Category</span>
                <input className="ae-input" name="category" required />
              </label>
              <label className="ae-field">
                <span className="ae-field__label">Description</span>
                <input className="ae-input" name="description" />
              </label>
              <div className="ae-grid ae-grid--two">
                <label className="ae-field">
                  <span className="ae-field__label">Expected amount ({finance.currency})</span>
                  <input
                    className="ae-input"
                    name="amount"
                    type="number"
                    min="0.01"
                    step="0.01"
                    required
                  />
                </label>
                <label className="ae-field">
                  <span className="ae-field__label">Frequency</span>
                  <select className="ae-input" name="frequency" defaultValue="monthly">
                    <option value="weekly">Weekly</option>
                    <option value="monthly">Monthly</option>
                    <option value="quarterly">Quarterly</option>
                    <option value="annual">Annual</option>
                  </select>
                </label>
              </div>
              <label className="ae-field">
                <span className="ae-field__label">Next due date</span>
                <input className="ae-input" name="nextDueOn" type="date" required />
              </label>
              <button className="ae-button" type="submit" disabled={busy}>
                Save reminder
              </button>
            </form>
            <h3 className="ae-section-title">Match a recorded expense</h3>
            <form className="ae-form" onSubmit={matchRecurring}>
              <label className="ae-field">
                <span className="ae-field__label">Recurring cost</span>
                <select className="ae-input" name="recurringCostId" required>
                  <option value="">Select recurring cost</option>
                  {finance.recurringCosts.map((summary) => (
                    <option key={summary.recurringCost.id} value={summary.recurringCost.id}>
                      {summary.recurringCost.vendor} · {summary.recurringCost.category}
                    </option>
                  ))}
                </select>
              </label>
              <label className="ae-field">
                <span className="ae-field__label">Recorded expense</span>
                <select className="ae-input" name="entryId" required>
                  <option value="">Select expense</option>
                  {entries.map((entry) => (
                    <option key={entry.id} value={entry.id}>
                      {entry.category} · {money(entry.baseAmountMinor, entry.currency)} ·{' '}
                      {entry.occurredOn}
                    </option>
                  ))}
                </select>
              </label>
              <button className="ae-button" type="submit" disabled={busy}>
                Match expense
              </button>
            </form>
          </div>
        </section>

        <section className="ae-card">
          <div className="ae-card__body">
            <h2 className="ae-section-title">Budgets and thresholds</h2>
            {finance.budgets.length === 0 ? (
              <p className="ae-muted">No budget is recorded.</p>
            ) : (
              <div className="ae-operations__list">
                {finance.budgets.map((summary) => (
                  <div className="ae-operations__row" key={summary.budget.id}>
                    <div>
                      <strong>{summary.budget.name}</strong>
                      <p className="ae-muted">
                        {summary.budget.scope} · {summary.threshold.state} ·{' '}
                        {summary.threshold.detail}
                      </p>
                    </div>
                    <StatusPill tone={tone(summary.threshold.state)}>
                      {summary.threshold.percentUsed === null
                        ? 'No plan'
                        : `${summary.threshold.percentUsed}%`}
                    </StatusPill>
                  </div>
                ))}
              </div>
            )}
            <h3 className="ae-section-title">Budget revisions</h3>
            {finance.budgetRevisions.length === 0 ? (
              <p className="ae-muted">No budget revision is recorded.</p>
            ) : (
              <div className="ae-operations__list">
                {finance.budgetRevisions.map((revision) => (
                  <div className="ae-operations__row" key={revision.id}>
                    <div>
                      <strong>Version {revision.version}</strong>
                      <p className="ae-muted">{revision.reason}</p>
                    </div>
                    <div className="ae-operations__actions">
                      <StatusPill tone={tone(revision.status)}>{revision.status}</StatusPill>
                      {revision.status === 'proposed' ? (
                        <button
                          className="ae-button ae-button--small"
                          type="button"
                          disabled={busy}
                          onClick={() => void requestBudgetRevisionApplication(revision)}
                        >
                          Request approval to apply
                        </button>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            )}
            <h3 className="ae-section-title">Propose a budget revision</h3>
            <form className="ae-form" onSubmit={proposeRevision}>
              <label className="ae-field">
                <span className="ae-field__label">Budget</span>
                <select className="ae-input" name="budgetId" required>
                  <option value="">Select budget</option>
                  {finance.budgets.map((summary) => (
                    <option key={summary.budget.id} value={summary.budget.id}>
                      {summary.budget.name} · version {summary.budget.version}
                    </option>
                  ))}
                </select>
              </label>
              <label className="ae-field">
                <span className="ae-field__label">Reason</span>
                <input className="ae-input" name="reason" required />
              </label>
              <div className="ae-grid ae-grid--two">
                <label className="ae-field">
                  <span className="ae-field__label">Warning threshold %</span>
                  <input
                    className="ae-input"
                    name="thresholdPercent"
                    type="number"
                    min="1"
                    max="100"
                    defaultValue="80"
                  />
                </label>
              </div>
              <label className="ae-field">
                <span className="ae-field__label">Lines: category | planned amount</span>
                <textarea
                  className="ae-input ae-textarea"
                  name="lines"
                  rows={3}
                  placeholder="Software | 50000&#10;Travel | 120000"
                  required
                />
              </label>
              <button className="ae-button" type="submit" disabled={busy}>
                Propose revision
              </button>
            </form>
            <h3 className="ae-section-title">Revenue by customer</h3>
            {finance.revenue.byCustomer.length === 0 ? (
              <p className="ae-muted">No recorded revenue is attributable to a customer.</p>
            ) : (
              <div className="ae-operations__list">
                {finance.revenue.byCustomer.map((customer) => (
                  <div className="ae-operations__row" key={customer.customerId ?? customer.name}>
                    <span>{customer.name}</span>
                    <strong>{money(customer.revenueMinor, finance.currency)}</strong>
                  </div>
                ))}
              </div>
            )}
            <h3 className="ae-section-title">Forecast</h3>
            <form className="ae-form ae-form--inline" onSubmit={generateForecast}>
              <label className="ae-field">
                <span className="ae-field__label">Horizon (months)</span>
                <input
                  className="ae-input"
                  name="horizonMonths"
                  type="number"
                  min="1"
                  max="24"
                  defaultValue="3"
                />
              </label>
              <button className="ae-button" type="submit" disabled={busy}>
                Generate forecast
              </button>
            </form>
            {finance.forecasts.length === 0 ? (
              <p className="ae-muted">No forecast has been generated.</p>
            ) : (
              <div className="ae-operations__list">
                {finance.forecasts.slice(0, 3).map((forecast) => (
                  <div className="ae-operations__row" key={forecast.id}>
                    <div>
                      <strong>
                        {forecast.horizonMonths} months · {forecast.confidence} confidence
                      </strong>
                      <p className="ae-muted">{forecast.method}</p>
                    </div>
                    <strong>
                      {money(forecast.scenarios[1]?.netMinor ?? 0, forecast.currency)}
                    </strong>
                  </div>
                ))}
              </div>
            )}
            <h3 className="ae-section-title">Management reports</h3>
            <form className="ae-form ae-form--inline" onSubmit={generateReport}>
              <label className="ae-field">
                <span className="ae-field__label">Report</span>
                <select className="ae-input" name="kind" defaultValue="profit_and_loss">
                  <option value="profit_and_loss">Profit and loss</option>
                  <option value="revenue_expense">Revenue and expense</option>
                  <option value="cash_flow">Cash flow</option>
                  <option value="budget_vs_actual">Budget versus actual</option>
                  <option value="receivables_ageing">Receivables ageing</option>
                  <option value="recurring_costs">Recurring costs</option>
                  <option value="department">Department</option>
                  <option value="project">Project</option>
                </select>
              </label>
              <button className="ae-button" type="submit" disabled={busy}>
                Generate report
              </button>
            </form>
            {finance.reports.length === 0 ? (
              <p className="ae-muted">No finance report has been generated.</p>
            ) : (
              <div className="ae-operations__list">
                {finance.reports.slice(0, 5).map((report) => (
                  <div className="ae-operations__row" key={report.id}>
                    <div>
                      <strong>{report.kind}</strong>
                      <p className="ae-muted">
                        {report.periodStart} to {report.periodEnd} · {report.rows.length} rows
                      </p>
                    </div>
                    <a
                      className="ae-button ae-button--small"
                      href={`/api/business-operations/finance/reports/${report.id}/export`}
                    >
                      Export CSV
                    </a>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>

      <section className="ae-card">
        <div className="ae-card__body">
          <h2 className="ae-section-title">Limitations and provenance</h2>
          <ul className="ae-muted">
            {finance.limitations.map((limitation) => (
              <li key={limitation}>{limitation}</li>
            ))}
          </ul>
          <p className="ae-muted">
            Last calculated {new Date(finance.generatedAt).toLocaleString()}. Forecasts and
            projections are not guarantees.
          </p>
        </div>
      </section>
    </div>
  );
}
