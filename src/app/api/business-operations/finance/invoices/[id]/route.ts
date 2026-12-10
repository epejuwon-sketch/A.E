import { getBusinessOperationsService } from '@/lib/modules/business-operations';
import { noStoreJson, requestId } from '@/lib/platform/http';

import { businessOperationsErrorResponse, requireBusinessOperationsSession } from '../../../http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  const id = requestId(request);
  try {
    const ownerId = await requireBusinessOperationsSession();
    const { id: invoiceId } = await context.params;
    const invoice = await getBusinessOperationsService().getInvoice(ownerId, invoiceId);
    if (!invoice)
      return noStoreJson(
        { error: { code: 'not_found', message: 'Invoice not found.' }, requestId: id },
        { status: 404 },
      );
    return noStoreJson({ invoice, requestId: id });
  } catch (error) {
    return businessOperationsErrorResponse(error, id, 'finance.invoice.read');
  }
}
