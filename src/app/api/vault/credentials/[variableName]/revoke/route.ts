import { getVaultService } from '@/lib/modules/vault';
import { credentialRevokeSchema } from '@/lib/modules/vault/schema';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';

import { requireVaultOwnerWrite, vaultErrorResponse } from '../../../guard';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface Params {
  params: Promise<{ variableName: string }>;
}

export async function POST(request: Request, { params }: Params) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireVaultOwnerWrite();
    const { variableName } = await params;
    const payload = await readJsonBody(request, credentialRevokeSchema);
    await getVaultService().revokeCredential(session.subject, variableName, payload);
    return noStoreJson({ revoked: variableName, requestId: id });
  } catch (error) {
    return vaultErrorResponse(error, id, 'vault.credentials.revoke');
  }
}
