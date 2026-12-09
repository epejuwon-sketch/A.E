import type { Metadata } from 'next';

import { SignInPanel } from '@/components/auth/SignInPanel';
import { SkillforgePanel } from '@/components/skillforge/SkillforgePanel';
import { PageHeader } from '@/components/ui/PageHeader';
import { getPageAuth } from '@/lib/identity/page-auth';
import { OWNER_ID } from '@/lib/modules/account';
import { getSkillforgeService } from '@/lib/modules/skillforge';

export const metadata: Metadata = { title: 'SKILLFORGE' };
export const dynamic = 'force-dynamic';

export default async function SkillforgePage() {
  const auth = await getPageAuth();

  if (!auth.session) {
    return (
      <SignInPanel
        providers={auth.providers}
        devSessionEnabled={auth.devSessionEnabled}
        devAdminEnabled={auth.devAdminEnabled}
        title="SKILLFORGE is private"
        description="Sign in as the owner to develop, validate and govern reusable A E skills."
      />
    );
  }

  if (auth.session.subject !== OWNER_ID) {
    return (
      <div className="ae-page">
        <div className="ae-page__inner">
          <PageHeader eyebrow="Restricted" title="SKILLFORGE">
            Owner access is required. Skill manifests, research evidence and execution history are
            never exposed to ordinary members.
          </PageHeader>
        </div>
      </div>
    );
  }

  const service = getSkillforgeService();
  const [status, list, gaps] = await Promise.all([
    service.status(auth.session.subject),
    service.list(auth.session.subject, { limit: 200 }),
    service.listGaps(auth.session.subject, 20),
  ]);

  return (
    <div className="ae-page">
      <div className="ae-page__inner">
        <SkillforgePanel initialStatus={status} initialSkills={list.items} initialGaps={gaps} />
      </div>
    </div>
  );
}
