import { getVaultService } from '@/lib/modules/vault';
import { credentialPreviewSchema } from '@/lib/modules/vault/schema';
import { assertSameOrigin, noStoreJson, readJsonBody, requestId } from '@/lib/platform/http';

import { requireVaultOwnerWrite, vaultErrorResponse } from '../../guard';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(request: Request) {
  const id = requestId(request);
  try {
    assertSameOrigin(request);
    const session = await requireVaultOwnerWrite();
    const payload = await readJsonBody(request, credentialPreviewSchema, 1_100_000);
    const preview = await getVaultService().previewImport(session.subject, payload);
    return noStoreJson({ preview, requestId: id });
  } catch (error) {
    return vaultErrorResponse(error, id, 'vault.credentials.preview');
  }
}
