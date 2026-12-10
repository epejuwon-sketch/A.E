import type { Metadata } from 'next';
import Link from 'next/link';

import { SignInPanel } from '@/components/auth/SignInPanel';
import { StudioLibrary } from '@/components/studio/StudioLibrary';
import { PageHeader } from '@/components/ui/PageHeader';
import { StatusPill } from '@/components/ui/StatusPill';
import { getPageAuth } from '@/lib/identity/page-auth';
import { OWNER_ID } from '@/lib/modules/account';
import { getMultimodalService } from '@/lib/modules/multimodal';
import { getStudioService } from '@/lib/modules/studio';

export const metadata: Metadata = { title: 'Creative Studio' };
export const dynamic = 'force-dynamic';

export default async function StudioPage() {
  const auth = await getPageAuth();

  if (!auth.session) {
    return (
      <SignInPanel
        providers={auth.providers}
        devSessionEnabled={auth.devSessionEnabled}
        devAdminEnabled={auth.devAdminEnabled}
        title="Creative Studio is private"
        description="Sign in as the owner to create projects, reuse private media and export compositions."
      />
    );
  }

  if (auth.session.subject !== OWNER_ID) {
    return (
      <div className="ae-page">
        <div className="ae-page__inner">
          <PageHeader eyebrow="Restricted" title="Creative Studio">
            Owner access is required. Project briefs, brand kits, compositions and export provenance
            are never exposed to ordinary members.
          </PageHeader>
        </div>
      </div>
    );
  }

  const studio = getStudioService();
  const [projects, brandKits] = await Promise.all([
    Promise.resolve(studio.listProjects(auth.session.subject, { limit: 24 })),
    Promise.resolve(studio.listBrandKits(auth.session.subject)),
  ]);
  const status = studio.status(auth.session.subject);
  const recentMedia = getMultimodalService().listMedia(auth.session.subject, {
    kind: 'image',
    limit: 8,
    offset: 0,
  });

  return (
    <div className="ae-page">
      <div className="ae-page__inner ae-studio-page">
        <PageHeader
          eyebrow="Create"
          title="Creative Studio"
          aside={
            <span className="ae-inline">
              <StatusPill tone="positive">owner only</StatusPill>
              <Link href="/media" className="ae-button ae-button--sm ae-button--quiet">
                Media Library
              </Link>
            </span>
          }
        >
          Projects, brand kits, composition versions and verified exports. Provider readiness is
          reported honestly; nothing is presented as connected before verification.
        </PageHeader>
        <StudioLibrary
          initial={projects}
          brandKits={brandKits}
          status={status}
          recentMedia={recentMedia}
        />
      </div>
    </div>
  );
}
