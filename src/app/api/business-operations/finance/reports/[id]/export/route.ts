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
    const { id: reportId } = await context.params;
    const exported = await getBusinessOperationsService().exportFinanceReportCsv(ownerId, reportId);
    return new Response(exported.csv, {
      status: 200,
      headers: {
        'content-type': 'text/csv; charset=utf-8',
        'content-disposition': `attachment; filename="${exported.filename}"`,
        'cache-control': 'no-store',
        'x-content-hash': exported.hash,
        'x-request-id': id,
      },
    });
  } catch (error) {
    return businessOperationsErrorResponse(error, id, 'finance.report.export');
  }
}

export function POST() {
  return noStoreJson(
    { error: { code: 'method_not_allowed', message: 'Use GET to export a finance report.' } },
    { status: 405 },
  );
}
