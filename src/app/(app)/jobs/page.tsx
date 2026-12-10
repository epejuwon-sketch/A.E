import type { Metadata } from 'next';

import { SignInPanel } from '@/components/auth/SignInPanel';
import { JobCentre } from '@/components/jobs/JobCentre';
import { PageHeader } from '@/components/ui/PageHeader';
import { getPageAuth } from '@/lib/identity/page-auth';

export const metadata: Metadata = { title: 'Jobs' };
export const dynamic = 'force-dynamic';

export default async function JobsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const auth = await getPageAuth();
  const params = await searchParams;
  const initialJobId = typeof params.job === 'string' ? params.job : undefined;

  if (!auth.session) {
    return (
      <SignInPanel
        providers={auth.providers}
        devSessionEnabled={auth.devSessionEnabled}
        devAdminEnabled={auth.devAdminEnabled}
        title="Jobs are private"
        description="Sign in to schedule work, inspect execution history and read notifications."
      />
    );
  }

  return (
    <div className="ae-page">
      <div className="ae-page__inner ae-page__inner--wide">
        <PageHeader eyebrow="Operations" title="Job Centre">
          Durable background work, recurring schedules and the owner notification inbox. A saved
          schedule is not an executed job, and a queued event is not an acknowledged event.
        </PageHeader>
        <JobCentre initialJobId={initialJobId} />
      </div>
    </div>
  );
}
