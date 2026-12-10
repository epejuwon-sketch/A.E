import { getBusinessExecutionService } from '@/lib/modules/business-execution';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';

import { businessExecutionErrorResponse, requireBusinessExecutionSession } from '../http';
import { updateExecutionSettingsSchema } from '../schema';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request) {
  const id = requestId(request);
  try {
    const ownerId = await requireBusinessExecutionSession();
    const organisationId = new URL(request.url).searchParams.get('organisationId');
    if (!organisationId) {
      return noStoreJson(
        {
          error: { code: 'validation_error', message: 'An organisation id is required.' },
          requestId: id,
        },
        { status: 400 },
      );
    }
    const overview = await getBusinessExecutionService().overview(ownerId, organisationId);
    return noStoreJson({
      settings: overview.settingsByOrganisation[organisationId] ?? null,
      capabilities: overview.actionAvailability,
      requestId: id,
    });
  } catch (error) {
    return businessExecutionErrorResponse(error, id, 'settings.read');
  }
}

export async function PATCH(request: Request) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const ownerId = await requireBusinessExecutionSession({ write: true });
    const payload = await readJsonBody(request, updateExecutionSettingsSchema);
    const settings = await getBusinessExecutionService().updateSettings(
      ownerId,
      payload.organisationId,
      payload.enabledCapabilities,
    );
    return noStoreJson({ settings, requestId: id });
  } catch (error) {
    return businessExecutionErrorResponse(error, id, 'settings.update');
  }
}
