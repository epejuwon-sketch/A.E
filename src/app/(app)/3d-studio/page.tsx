import type { Metadata } from 'next';

import { SignInPanel } from '@/components/auth/SignInPanel';
import { ThreeLibrary } from '@/components/three/ThreeLibrary';
import { getPageAuth } from '@/lib/identity/page-auth';
import { OWNER_ID } from '@/lib/modules/account';
import { getThreeService } from '@/lib/modules/three';

export const metadata: Metadata = { title: '3D Studio' };
export const dynamic = 'force-dynamic';

export default async function ThreeStudioPage() {
  const auth = await getPageAuth();
  if (!auth.session) {
    return (
      <SignInPanel
        providers={auth.providers}
        devSessionEnabled={auth.devSessionEnabled}
        devAdminEnabled={auth.devAdminEnabled}
        title="3D Studio is private"
        description="Sign in as the owner to create procedural 3D scenes and game assets."
      />
    );
  }
  if (auth.session.subject !== OWNER_ID) {
    return (
      <div className="ae-page">
        <div className="ae-page__inner">
          <h1>3D Studio</h1>
          <p>Owner access is required. 3D projects are private to the owner.</p>
        </div>
      </div>
    );
  }
  const service = getThreeService();
  const [status, projects] = await Promise.all([
    service.status(auth.session.subject),
    Promise.resolve(service.listProjects(auth.session.subject, { status: 'active', limit: 24 })),
  ]);
  return (
    <div className="ae-page">
      <div className="ae-page__inner ae-three-page">
        <ThreeLibrary initial={projects} status={status} />
      </div>
    </div>
  );
}
