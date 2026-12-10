import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { SignInPanel } from '@/components/auth/SignInPanel';
import { ResearchMonitorDetailView } from '@/components/research/ResearchMonitorDetailView';
import { getPageAuth } from '@/lib/identity/page-auth';
import { getMonitoringService } from '@/lib/modules/research';

export const metadata: Metadata = { title: 'Research monitor' };
export const dynamic = 'force-dynamic';

export default async function ResearchMonitorPage({ params }: { params: Promise<{ id: string }> }) {
  const auth = await getPageAuth();
  if (!auth.session) {
    return (
      <SignInPanel
        providers={auth.providers}
        devSessionEnabled={auth.devSessionEnabled}
        devAdminEnabled={auth.devAdminEnabled}
        title="Monitors stay private"
        description="Sign in to review monitored research runs and the sources they recorded."
      />
    );
  }
  const { id } = await params;
  const monitor = await getMonitoringService().get(auth.session.subject, id);
  if (!monitor) notFound();
  return <ResearchMonitorDetailView initial={monitor} />;
}
