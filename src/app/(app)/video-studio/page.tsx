import type { Metadata } from 'next';
import Link from 'next/link';

import { SignInPanel } from '@/components/auth/SignInPanel';
import { PageHeader } from '@/components/ui/PageHeader';
import { StatusPill } from '@/components/ui/StatusPill';
import { VideoLibrary } from '@/components/video/VideoLibrary';
import { getPageAuth } from '@/lib/identity/page-auth';
import { OWNER_ID } from '@/lib/modules/account';
import { getMultimodalService } from '@/lib/modules/multimodal';
import { getStudioService } from '@/lib/modules/studio';
import { getVideoService } from '@/lib/modules/video';

export const metadata: Metadata = { title: 'Video Studio' };
export const dynamic = 'force-dynamic';

export default async function VideoStudioPage() {
  const auth = await getPageAuth();

  if (!auth.session) {
    return (
      <SignInPanel
        providers={auth.providers}
        devSessionEnabled={auth.devSessionEnabled}
        devAdminEnabled={auth.devAdminEnabled}
        title="Video Studio is private"
        description="Sign in as the owner to compose video timelines, motion and verified exports."
      />
    );
  }

  if (auth.session.subject !== OWNER_ID) {
    return (
      <div className="ae-page">
        <div className="ae-page__inner">
          <PageHeader eyebrow="Restricted" title="Video Studio">
            Owner access is required. Project timelines, media, export provenance and assistant
            drafts are never exposed to ordinary members.
          </PageHeader>
        </div>
      </div>
    );
  }

  const video = getVideoService();
  const [projects, status, studioProjects] = await Promise.all([
    Promise.resolve(video.listProjects(auth.session.subject, { limit: 24 })),
    video.status(auth.session.subject),
    Promise.resolve(getStudioService().listProjects(auth.session.subject, { limit: 20 })),
  ]);
  const recentMedia = getMultimodalService().listMedia(auth.session.subject, {
    kind: 'image',
    limit: 8,
    offset: 0,
  });

  return (
    <div className="ae-page">
      <div className="ae-page__inner ae-studio-page ae-video-page">
        <PageHeader
          eyebrow="Create"
          title="Video Studio"
          aside={
            <span className="ae-inline">
              <StatusPill tone="positive">owner only</StatusPill>
              <Link href="/media" className="ae-button ae-button--sm ae-button--quiet">
                Media Library
              </Link>
              <Link href="/studio" className="ae-button ae-button--sm ae-button--quiet">
                Creative Studio
              </Link>
            </span>
          }
        >
          Timeline editing, motion and transitions, media production and browser exports. Server
          encoding is unavailable, and provider readiness is reported honestly.
        </PageHeader>
        <VideoLibrary
          initial={projects}
          status={status}
          studioProjects={studioProjects}
          recentMedia={recentMedia}
        />
      </div>
    </div>
  );
}
