import { getBusinessOperationsService } from '@/lib/modules/business-operations';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';

import { businessOperationsErrorResponse, requireBusinessOperationsSession } from '../../http';
import { updateDepartmentSchema } from '../../schema';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function PATCH(request: Request, context: RouteContext) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const ownerId = await requireBusinessOperationsSession();
    const { id: departmentId } = await context.params;
    const payload = await readJsonBody(request, updateDepartmentSchema);
    const department = await getBusinessOperationsService().updateDepartment(
      ownerId,
      departmentId,
      payload,
    );
    return noStoreJson({ department, requestId: id });
  } catch (error) {
    return businessOperationsErrorResponse(error, id, 'departments.update');
  }
}
