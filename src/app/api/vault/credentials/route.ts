import { getVaultService } from '@/lib/modules/vault';
import { noStoreJson, requestId } from '@/lib/platform/http';

import { requireVaultOwnerRead, vaultErrorResponse } from '../guard';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request) {
  const id = requestId(request);
  try {
    const session = await requireVaultOwnerRead();
    const service = getVaultService();
    const [status, credentials, providers, environment] = await Promise.all([
      service.status(session.subject),
      service.listCredentials(session.subject, { includeRevoked: true }),
      service.providerHealth(session.subject),
      service.environmentStatus(session.subject),
    ]);
    return noStoreJson({ status, credentials, providers, environment, requestId: id });
  } catch (error) {
    return vaultErrorResponse(error, id, 'vault.credentials.list');
  }
}
