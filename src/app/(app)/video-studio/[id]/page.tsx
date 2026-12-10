import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';

import { SignInPanel } from '@/components/auth/SignInPanel';
import { PageHeader } from '@/components/ui/PageHeader';
import { VideoWorkspace } from '@/components/video/VideoWorkspace';
import { getPageAuth } from '@/lib/identity/page-auth';
import { OWNER_ID } from '@/lib/modules/account';
import { getMultimodalService } from '@/lib/modules/multimodal';
import type { MediaAssetSummary, MediaListResult } from '@/lib/modules/multimodal';
import { getStudioService } from '@/lib/modules/studio';
import { getVideoService } from '@/lib/modules/video';

export const metadata: Metadata = { title: 'Video project' };
export const dynamic = 'force-dynamic';

interface PageProps {
  params: Promise<{ id: string }>;
}

function library(ownerId: string): MediaListResult {
  const service = getMultimodalService();
  const items: MediaAssetSummary[] = [
    ...service.listMedia(ownerId, { kind: 'image', limit: 24, offset: 0 }).items,
    ...service.listMedia(ownerId, { kind: 'video', limit: 24, offset: 0 }).items,
    ...service.listMedia(ownerId, { kind: 'audio', limit: 24, offset: 0 }).items,
  ]
    .sort((left, right) => right.createdAt.localeCompare(left.createdAt))
    .slice(0, 60);
  return { items, total: items.length, limit: 60, offset: 0 };
}

export default async function VideoProjectPage({ params }: PageProps) {
  const auth = await getPageAuth();

  if (!auth.session) {
    return (
      <SignInPanel
        providers={auth.providers}
        devSessionEnabled={auth.devSessionEnabled}
        devAdminEnabled={auth.devAdminEnabled}
        title="This video project is private"
        description="Sign in as the owner to open private video timelines and media."
      />
    );
  }

  if (auth.session.subject !== OWNER_ID) {
    return (
      <div className="ae-page">
        <div className="ae-page__inner">
          <PageHeader eyebrow="Restricted" title="Video project">
            Owner access is required. Video projects are private to the owner.
          </PageHeader>
          <Link href="/video-studio" className="ae-button ae-button--sm ae-button--quiet">
            Back to Video Studio
          </Link>
        </div>
      </div>
    );
  }

  const { id } = await params;
  const video = getVideoService();
  const project = await video.projectDetail(auth.session.subject, id);
  if (!project) notFound();
  const [status, studioProjects] = await Promise.all([
    video.status(auth.session.subject),
    Promise.resolve(getStudioService().listProjects(auth.session.subject, { limit: 20 })),
  ]);

  return (
    <div className="ae-page">
      <div className="ae-page__inner ae-studio-page ae-video-page">
        <VideoWorkspace
          initial={project}
          status={status}
          studioProjects={studioProjects}
          availableMedia={library(auth.session.subject)}
        />
      </div>
    </div>
  );
}
