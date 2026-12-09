import type { Metadata } from 'next';

import { SignInPanel } from '@/components/auth/SignInPanel';
import { ResearchWorkspace } from '@/components/research/ResearchWorkspace';
import { getPageAuth } from '@/lib/identity/page-auth';
import { getResearchService } from '@/lib/modules/research';

export const metadata: Metadata = { title: 'Research' };
export const dynamic = 'force-dynamic';

export default async function ResearchPage() {
  const auth = await getPageAuth();

  if (!auth.session) {
    return (
      <SignInPanel
        providers={auth.providers}
        devSessionEnabled={auth.devSessionEnabled}
        devAdminEnabled={auth.devAdminEnabled}
        title="Research stays private"
        description="Sign in to plan investigations, gather sources and keep cited reports under your own account."
      />
    );
  }

  const service = getResearchService();
  const [list, status] = await Promise.all([
    service.list(auth.session.subject, { limit: 50 }),
    service.status(auth.session.subject),
  ]);

  return <ResearchWorkspace initialItems={list.items} initialProvider={status.searchProvider} />;
}
