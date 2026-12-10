import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';

import { SignInPanel } from '@/components/auth/SignInPanel';
import { ThreeWorkspace } from '@/components/three/ThreeWorkspace';
import { getPageAuth } from '@/lib/identity/page-auth';
import { OWNER_ID } from '@/lib/modules/account';
import { getMultimodalService } from '@/lib/modules/multimodal';
import type { MediaAssetSummary, MediaListResult } from '@/lib/modules/multimodal';
import { getThreeService } from '@/lib/modules/three';

export const metadata: Metadata = { title: '3D project' };
export const dynamic = 'force-dynamic';

interface PageProps {
  params: Promise<{ id: string }>;
}

function library(ownerId: string): MediaListResult {
  const service = getMultimodalService();
  const items: MediaAssetSummary[] = [
    ...service.listMedia(ownerId, { kind: 'image', limit: 30, offset: 0 }).items,
    ...service.listMedia(ownerId, { kind: 'model', limit: 30, offset: 0 }).items,
  ]
    .sort((left, right) => right.createdAt.localeCompare(left.createdAt))
    .slice(0, 50);
  return { items, total: items.length, limit: 50, offset: 0 };
}

export default async function ThreeProjectPage({ params }: PageProps) {
  const auth = await getPageAuth();
  if (!auth.session) {
    return (
      <SignInPanel
        providers={auth.providers}
        devSessionEnabled={auth.devSessionEnabled}
        devAdminEnabled={auth.devAdminEnabled}
        title="This 3D project is private"
        description="Sign in as the owner to open private 3D scenes and game assets."
      />
    );
  }
  if (auth.session.subject !== OWNER_ID) {
    return (
      <div className="ae-page">
        <div className="ae-page__inner">
          <h1>3D project</h1>
          <p>Owner access is required. 3D projects are private to the owner.</p>
          <Link href="/3d-studio" className="ae-button ae-button--sm ae-button--quiet">
            Back to 3D Studio
          </Link>
        </div>
      </div>
    );
  }
  const { id } = await params;
  const service = getThreeService();
  const project = await service.projectDetail(auth.session.subject, id);
  if (!project) notFound();
  const status = await service.status(auth.session.subject);
  return (
    <div className="ae-page">
      <div className="ae-page__inner ae-three-page">
        <ThreeWorkspace initial={project} status={status} media={library(auth.session.subject)} />
      </div>
    </div>
  );
}
