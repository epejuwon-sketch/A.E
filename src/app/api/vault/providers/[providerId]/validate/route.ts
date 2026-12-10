import { getVaultService } from '@/lib/modules/vault';
import { assertSameOrigin, noStoreJson, requestId } from '@/lib/platform/http';

import { requireVaultOwnerWrite, vaultErrorResponse } from '../../../guard';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface Params {
  params: Promise<{ providerId: string }>;
}

export async function POST(request: Request, { params }: Params) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireVaultOwnerWrite();
    const { providerId } = await params;
    const provider = await getVaultService().validateProvider(session.subject, providerId);
    return noStoreJson({ provider, requestId: id });
  } catch (error) {
    return vaultErrorResponse(error, id, 'vault.providers.validate');
  }
}
