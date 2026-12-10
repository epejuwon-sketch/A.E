import type { Metadata } from 'next';
import Link from 'next/link';

import { SignInPanel } from '@/components/auth/SignInPanel';
import { MediaLibrary } from '@/components/media/MediaLibrary';
import { PageHeader } from '@/components/ui/PageHeader';
import { getPageAuth } from '@/lib/identity/page-auth';
import { OWNER_ID } from '@/lib/modules/account';
import { getMultimodalService } from '@/lib/modules/multimodal';

export const metadata: Metadata = { title: 'Media' };
export const dynamic = 'force-dynamic';

export default async function MediaPage() {
  const auth = await getPageAuth();

  if (!auth.session) {
    return (
      <SignInPanel
        providers={auth.providers}
        devSessionEnabled={auth.devSessionEnabled}
        devAdminEnabled={auth.devAdminEnabled}
        title="Media is private"
        description="Sign in as the owner to inspect uploaded, generated and edited media."
      />
    );
  }

  if (auth.session.subject !== OWNER_ID) {
    return (
      <div className="ae-page">
        <div className="ae-page__inner">
          <PageHeader eyebrow="Restricted" title="Media">
            Owner access is required. Stored media, prompts and generation provenance are never
            exposed to ordinary members.
          </PageHeader>
        </div>
      </div>
    );
  }

  const initial = getMultimodalService().listMedia(auth.session.subject);
  return (
    <div className="ae-page">
      <div className="ae-page__inner">
        <PageHeader
          eyebrow="Library"
          title="Media"
          aside={
            <Link href="/studio" className="ae-button ae-button--sm ae-button--quiet">
              Creative Studio
            </Link>
          }
        >
          Original uploads, generated images and edited versions with their provenance. Every asset
          is served through the owner-scoped attachment route.
        </PageHeader>
        <MediaLibrary initial={initial} />
      </div>
    </div>
  );
}
