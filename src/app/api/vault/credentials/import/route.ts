import { getVaultService } from '@/lib/modules/vault';
import { credentialImportSchema } from '@/lib/modules/vault/schema';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';

import { requireVaultOwnerWrite, vaultErrorResponse } from '../../guard';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(request: Request) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireVaultOwnerWrite();
    const payload = await readJsonBody(request, credentialImportSchema, 1_100_000);
    const result = await getVaultService().importCredentials(session.subject, payload);
    return noStoreJson({ result, requestId: id }, { status: 201 });
  } catch (error) {
    return vaultErrorResponse(error, id, 'vault.credentials.import');
  }
}
