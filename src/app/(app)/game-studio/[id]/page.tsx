import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import { SignInPanel } from '@/components/auth/SignInPanel';
import { GameStudioWorkspace } from '@/components/game/GameStudioWorkspace';
import { PageHeader } from '@/components/ui/PageHeader';
import { getPageAuth } from '@/lib/identity/page-auth';
import { OWNER_ID } from '@/lib/modules/account';
import { getGameService } from '@/lib/modules/game';
import { getThreeService } from '@/lib/modules/three';

export const metadata: Metadata = { title: 'Game Studio' };
export const dynamic = 'force-dynamic';

interface Props {
  params: Promise<{ id: string }>;
}

export default async function GameStudioProjectPage({ params }: Props) {
  const auth = await getPageAuth();

  if (!auth.session) {
    return (
      <SignInPanel
        providers={auth.providers}
        devSessionEnabled={auth.devSessionEnabled}
        devAdminEnabled={auth.devAdminEnabled}
        title="Game Studio is private"
        description="Sign in as the owner to open this game."
      />
    );
  }

  if (auth.session.subject !== OWNER_ID) {
    return (
      <div className="ae-page">
        <div className="ae-page__inner">
          <PageHeader eyebrow="Restricted" title="Game Studio">
            Owner access is required.
          </PageHeader>
        </div>
      </div>
    );
  }

  const { id } = await params;
  const service = getGameService();
  const [project, status] = await Promise.all([
    service.projectDetail(auth.session.subject, id),
    service.status(auth.session.subject),
  ]);
  if (!project) notFound();

  const three = getThreeService().listProjects(auth.session.subject, {
    status: 'active',
    sort: 'updated',
    limit: 100,
    offset: 0,
  });

  return (
    <div className="ae-page">
      <div className="ae-page__inner ae-game-page ae-game-page--workspace">
        <GameStudioWorkspace
          initial={project}
          status={status}
          threeProjects={three.items.map((entry) => ({
            id: entry.id,
            name: entry.name,
            currentVersion: entry.currentVersion,
            updatedAt: entry.updatedAt,
          }))}
        />
      </div>
    </div>
  );
}
