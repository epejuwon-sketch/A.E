import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';

import { SignInPanel } from '@/components/auth/SignInPanel';
import { StudioWorkspace } from '@/components/studio/StudioWorkspace';
import { PageHeader } from '@/components/ui/PageHeader';
import { getPageAuth } from '@/lib/identity/page-auth';
import { OWNER_ID } from '@/lib/modules/account';
import { getStudioService } from '@/lib/modules/studio';

export const metadata: Metadata = { title: 'Studio project' };
export const dynamic = 'force-dynamic';

interface PageProps {
  params: Promise<{ id: string }>;
}

export default async function StudioProjectPage({ params }: PageProps) {
  const auth = await getPageAuth();

  if (!auth.session) {
    return (
      <SignInPanel
        providers={auth.providers}
        devSessionEnabled={auth.devSessionEnabled}
        devAdminEnabled={auth.devAdminEnabled}
        title="This Studio project is private"
        description="Sign in as the owner to open private visual projects."
      />
    );
  }

  if (auth.session.subject !== OWNER_ID) {
    return (
      <div className="ae-page">
        <div className="ae-page__inner">
          <PageHeader eyebrow="Restricted" title="Studio project">
            Owner access is required. Studio projects are private to the owner.
          </PageHeader>
          <Link href="/studio" className="ae-button ae-button--sm ae-button--quiet">
            Back to Studio
          </Link>
        </div>
      </div>
    );
  }

  const { id } = await params;
  const studio = getStudioService();
  const project = studio.projectDetail(auth.session.subject, id);
  const brandKits = studio.listBrandKits(auth.session.subject);
  if (!project) notFound();

  return (
    <div className="ae-page">
      <div className="ae-page__inner ae-studio-page">
        <StudioWorkspace initial={project} brandKits={brandKits} />
      </div>
    </div>
  );
}
