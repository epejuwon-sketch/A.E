import { getBusinessOperationsService } from '@/lib/modules/business-operations';
import { ValidationError } from '@/lib/platform/errors';
import { assertSameOrigin, noStoreJson, requestId } from '@/lib/platform/http';

import { businessOperationsErrorResponse, requireBusinessOperationsSession } from '../http';
import {
  createCreditNoteSchema,
  createInvoiceSchema,
  createRecurringCostSchema,
  generateFinanceReportSchema,
  generateForecastSchema,
  matchRecurringCostSchema,
  proposeBudgetRevisionSchema,
  recordInvoicePaymentSchema,
  updateRecurringCostStatusSchema,
} from '../schema';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

function queryValue(url: URL, key: string): string | null {
  const value = url.searchParams.get(key);
  return value && value.trim() ? value.trim() : null;
}

export async function GET(request: Request) {
  const id = requestId(request);
  try {
    const ownerId = await requireBusinessOperationsSession();
    const url = new URL(request.url);
    const organisationId = queryValue(url, 'organisationId');
    if (!organisationId)
      return noStoreJson(
        {
          error: { code: 'validation', message: 'organisationId is required.' },
          requestId: id,
        },
        { status: 400 },
      );
    const overview = await getBusinessOperationsService().financeOverview(ownerId, organisationId, {
      periodStart: queryValue(url, 'periodStart') ?? undefined,
      periodEnd: queryValue(url, 'periodEnd') ?? undefined,
      openingBalanceMinor: queryValue(url, 'openingBalanceMinor')
        ? Number(queryValue(url, 'openingBalanceMinor'))
        : null,
      openingBalanceEvidence: queryValue(url, 'openingBalanceEvidence') ?? null,
    });
    return noStoreJson({ overview, requestId: id });
  } catch (error) {
    return businessOperationsErrorResponse(error, id, 'finance.overview');
  }
}

export async function POST(request: Request) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const ownerId = await requireBusinessOperationsSession();
    const body = (await request.json()) as Record<string, unknown>;
    const action = typeof body.action === 'string' ? body.action : '';
    const organisationId = typeof body.organisationId === 'string' ? body.organisationId : '';
    if (!organisationId)
      return noStoreJson(
        {
          error: { code: 'validation', message: 'organisationId is required.' },
          requestId: id,
        },
        { status: 400 },
      );
    const service = getBusinessOperationsService();
    if (action === 'create_invoice') {
      const payload = createInvoiceSchema.parse(body.payload);
      return noStoreJson(
        {
          invoice: await service.createInvoice(ownerId, organisationId, payload),
          requestId: id,
        },
        { status: 201 },
      );
    }
    if (action === 'record_payment') {
      const invoiceId = typeof body.invoiceId === 'string' ? body.invoiceId : '';
      if (!invoiceId) throw new ValidationError('invoiceId is required.');
      const payload = recordInvoicePaymentSchema.parse(body.payload);
      return noStoreJson(
        {
          invoice: await service.recordInvoicePayment(ownerId, invoiceId, payload),
          requestId: id,
        },
        { status: 201 },
      );
    }
    if (action === 'create_credit_note') {
      const invoiceId = typeof body.invoiceId === 'string' ? body.invoiceId : '';
      if (!invoiceId) throw new ValidationError('invoiceId is required.');
      const payload = createCreditNoteSchema.parse(body.payload);
      return noStoreJson(
        {
          creditNote: await service.createCreditNote(ownerId, invoiceId, payload),
          requestId: id,
        },
        { status: 201 },
      );
    }
    if (action === 'create_recurring_cost') {
      const payload = createRecurringCostSchema.parse(body.payload);
      return noStoreJson(
        {
          recurringCost: await service.createRecurringCost(ownerId, organisationId, payload),
          requestId: id,
        },
        { status: 201 },
      );
    }
    if (action === 'update_recurring_status') {
      const recurringCostId = typeof body.recurringCostId === 'string' ? body.recurringCostId : '';
      if (!recurringCostId) throw new ValidationError('recurringCostId is required.');
      const payload = updateRecurringCostStatusSchema.parse(body.payload);
      return noStoreJson({
        recurringCost: await service.setRecurringCostStatus(
          ownerId,
          recurringCostId,
          payload.status,
        ),
        requestId: id,
      });
    }
    if (action === 'match_recurring_cost') {
      const recurringCostId = typeof body.recurringCostId === 'string' ? body.recurringCostId : '';
      if (!recurringCostId) throw new ValidationError('recurringCostId is required.');
      const payload = matchRecurringCostSchema.parse(body.payload);
      return noStoreJson({
        summary: await service.matchRecurringCost(ownerId, recurringCostId, payload.entryId),
        requestId: id,
      });
    }
    if (action === 'propose_budget_revision') {
      const budgetId = typeof body.budgetId === 'string' ? body.budgetId : '';
      if (!budgetId) throw new ValidationError('budgetId is required.');
      const payload = proposeBudgetRevisionSchema.parse(body.payload);
      return noStoreJson(
        {
          revision: await service.proposeBudgetRevision(ownerId, budgetId, payload),
          requestId: id,
        },
        { status: 201 },
      );
    }
    if (action === 'generate_forecast') {
      const payload = generateForecastSchema.parse(body.payload);
      return noStoreJson(
        {
          forecast: await service.generateForecast(ownerId, organisationId, payload.horizonMonths),
          requestId: id,
        },
        { status: 201 },
      );
    }
    if (action === 'generate_report') {
      const payload = generateFinanceReportSchema.parse(body.payload);
      return noStoreJson(
        {
          report: await service.generateFinanceReport(ownerId, organisationId, payload.kind, {
            periodStart: payload.periodStart,
            periodEnd: payload.periodEnd,
          }),
          requestId: id,
        },
        { status: 201 },
      );
    }
    return noStoreJson(
      {
        error: { code: 'not_found', message: 'Unknown finance action.' },
        requestId: id,
      },
      { status: 404 },
    );
  } catch (error) {
    return businessOperationsErrorResponse(error, id, 'finance.action');
  }
}
