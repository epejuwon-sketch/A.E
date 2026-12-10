import type { Metadata } from 'next';
import Link from 'next/link';

import { SignInPanel } from '@/components/auth/SignInPanel';
import { HistoryList } from '@/components/history/HistoryList';
import { PageHeader } from '@/components/ui/PageHeader';
import { StatusPill } from '@/components/ui/StatusPill';
import { getPageAuth } from '@/lib/identity/page-auth';
import { getConversationRepository } from '@/lib/modules/conversation';

export const metadata: Metadata = { title: 'History' };
export const dynamic = 'force-dynamic';

export default async function HistoryPage() {
  const auth = await getPageAuth();

  if (!auth.session) {
    return (
      <SignInPanel
        providers={auth.providers}
        devSessionEnabled={auth.devSessionEnabled}
        devAdminEnabled={auth.devAdminEnabled}
        title="History is private"
        description="Sign in to read, rename, save or delete your conversations."
      />
    );
  }

  const repository = getConversationRepository();
  const [status, page] = await Promise.all([
    repository.describe(),
    repository.list(auth.session.subject, { limit: 20 }),
  ]);

  return (
    <div className="ae-page">
      <div className="ae-page__inner">
        <PageHeader
          eyebrow="Memory"
          title="History"
          aside={
            <span className="ae-inline">
              <StatusPill tone={status.state === 'ready' ? 'positive' : 'warning'}>
                {status.state === 'ready' ? 'Durable storage' : status.state}
              </StatusPill>
              <Link href="/media" className="ae-button ae-button--sm ae-button--quiet">
                Media library
              </Link>
            </span>
          }
        >
          Every conversation is stored in the local SQLite database under your session. Save the
          ones worth keeping; delete the rest.
        </PageHeader>

        <HistoryList initialPage={page} status={status} />
      </div>
    </div>
  );
}
