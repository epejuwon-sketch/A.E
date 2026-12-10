import type { Metadata } from 'next';

import { OwnerSetupPanel } from '@/components/setup/OwnerSetupPanel';
import { PageHeader } from '@/components/ui/PageHeader';
import { getOwnerService } from '@/lib/modules/account';

export const metadata: Metadata = { title: 'Owner setup' };
export const dynamic = 'force-dynamic';

export default async function SetupPage() {
  const service = getOwnerService();
  await service.ensureProfile();
  const status = await service.bootstrapStatus();

  return (
    <div className="ae-page">
      <div className="ae-page__inner">
        <PageHeader eyebrow="First owner" title="Owner setup">
          Establish the owner password with a one-time server credential. No default password is
          created, and no plaintext credential is stored in the repository.
        </PageHeader>
        <OwnerSetupPanel
          ownerExists={status.ownerExists}
          enrollmentRequired={status.enrollmentRequired}
          bootstrapTokenConfigured={status.bootstrapTokenConfigured}
          identityConfigured={Boolean(
            process.env.A_E_OWNER_USERNAME?.trim() && process.env.A_E_OWNER_EMAIL?.trim(),
          )}
        />
      </div>
    </div>
  );
}
