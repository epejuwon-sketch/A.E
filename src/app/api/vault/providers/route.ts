import { getVaultService } from '@/lib/modules/vault';
import { noStoreJson, requestId } from '@/lib/platform/http';

import { requireVaultOwnerRead, vaultErrorResponse } from '../guard';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request) {
  const id = requestId(request);
  try {
    const session = await requireVaultOwnerRead();
    const providers = await getVaultService().providerHealth(session.subject);
    return noStoreJson({ providers, requestId: id });
  } catch (error) {
    return vaultErrorResponse(error, id, 'vault.providers.list');
  }
}
