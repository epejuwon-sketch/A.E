import { getOwnerService } from '@/lib/modules/account';
import { noStoreJson, requestId } from '@/lib/platform/http';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const id = requestId(request);
  const service = getOwnerService();
  await service.ensureProfile();
  const status = await service.bootstrapStatus();
  return noStoreJson({
    ownerExists: status.ownerExists,
    status: status.status,
    enrollmentRequired: status.enrollmentRequired,
    bootstrapTokenConfigured: status.bootstrapTokenConfigured,
    identityConfigured: Boolean(
      process.env.A_E_OWNER_USERNAME?.trim() && process.env.A_E_OWNER_EMAIL?.trim(),
    ),
    requestId: id,
  });
}
