import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { SignInPanel } from '@/components/auth/SignInPanel';
import { ResearchDetailView } from '@/components/research/ResearchDetailView';
import { getPageAuth } from '@/lib/identity/page-auth';
import { getResearchService } from '@/lib/modules/research';

export const metadata: Metadata = { title: 'Research investigation' };
export const dynamic = 'force-dynamic';

export default async function ResearchDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const auth = await getPageAuth();

  if (!auth.session) {
    return (
      <SignInPanel
        providers={auth.providers}
        devSessionEnabled={auth.devSessionEnabled}
        devAdminEnabled={auth.devAdminEnabled}
        title="Research stays private"
        description="Sign in to inspect this investigation. Research records are scoped to their owner."
      />
    );
  }

  const { id } = await params;
  const research = await getResearchService().get(auth.session.subject, id);
  if (!research) notFound();

  return <ResearchDetailView initialResearch={research} />;
}
