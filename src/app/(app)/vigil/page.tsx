import type { Metadata } from 'next';

import { SignInPanel } from '@/components/auth/SignInPanel';
import { PageHeader } from '@/components/ui/PageHeader';
import { VigilPanel } from '@/components/vigil/VigilPanel';
import { getPageAuth } from '@/lib/identity/page-auth';
import { OWNER_ID } from '@/lib/modules/account';
import { getVigilService } from '@/lib/modules/vigil';

export const metadata: Metadata = { title: 'VIGIL' };
export const dynamic = 'force-dynamic';

export default async function VigilPage() {
  const auth = await getPageAuth();

  if (!auth.session) {
    return (
      <SignInPanel
        providers={auth.providers}
        devSessionEnabled={auth.devSessionEnabled}
        devAdminEnabled={auth.devAdminEnabled}
        title="VIGIL is private"
        description="Sign in as the owner to inspect security evidence, incidents and governance."
      />
    );
  }

  if (auth.session.subject !== OWNER_ID) {
    return (
      <div className="ae-page">
        <div className="ae-page__inner">
          <PageHeader eyebrow="Restricted" title="VIGIL">
            Owner access is required. Security evidence, session inventory and incident records are
            never exposed to ordinary members.
          </PageHeader>
        </div>
      </div>
    );
  }

  const dashboard = await getVigilService().dashboard(auth.session.subject, auth.session.sessionId);

  return (
    <div className="ae-page">
      <div className="ae-page__inner ae-vigil">
        <VigilPanel initial={dashboard} />
      </div>
    </div>
  );
}
