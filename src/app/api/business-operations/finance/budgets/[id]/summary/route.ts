import { getBusinessOperationsService } from '@/lib/modules/business-operations';
import { noStoreJson, requestId } from '@/lib/platform/http';

import {
  businessOperationsErrorResponse,
  requireBusinessOperationsSession,
} from '../../../../http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  const id = requestId(request);
  try {
    const ownerId = await requireBusinessOperationsSession();
    const { id: budgetId } = await context.params;
    const summary = await getBusinessOperationsService().budgetSummary(ownerId, budgetId);
    return noStoreJson({ summary, requestId: id });
  } catch (error) {
    return businessOperationsErrorResponse(error, id, 'finance.budgets.summary');
  }
}
